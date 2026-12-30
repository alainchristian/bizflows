import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { getCurrencyFractionDigits } from '../common/intl/reference-data.js';
import type { PlanCode } from '../common/subscription-state.js';
import { UpdatePlatformPlanDto } from './dto/update-platform-plan.dto.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';

export interface PlanPriceItem {
  currency: string;
  monthlyPrice: number | null;
}

export interface PlatformPlanItem {
  code: PlanCode;
  name: string;
  prices: PlanPriceItem[];
  maxUsers: number | null;
  maxInvoicesPerMonth: number | null;
  updatedAt: string;
}

interface RawPlanRow {
  code: PlanCode;
  name: string;
  max_users: number | null;
  max_invoices_per_month: number | null;
  updated_at: Date | string;
}

interface RawPlanPriceRow {
  plan_code: PlanCode;
  currency: string;
  monthly_price: string | number | null;
}

const VALID_PLAN_CODES = new Set<string>(['free', 'starter', 'business']);

function sortPrices(prices: PlanPriceItem[]): PlanPriceItem[] {
  return [...prices].sort((a, b) => {
    if (a.currency === 'USD' && b.currency !== 'USD') return -1;
    if (b.currency === 'USD' && a.currency !== 'USD') return 1;
    return a.currency.localeCompare(b.currency);
  });
}

function mapPlan(row: RawPlanRow, priceRows: RawPlanPriceRow[]): PlatformPlanItem {
  const prices = sortPrices(
    priceRows.map((p) => ({
      currency: p.currency.trim(),
      monthlyPrice: p.monthly_price === null ? null : Number(p.monthly_price),
    })),
  );
  return {
    code: row.code,
    name: row.name,
    prices,
    maxUsers: row.max_users,
    maxInvoicesPerMonth: row.max_invoices_per_month,
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : new Date(row.updated_at).toISOString(),
  };
}

@Injectable()
export class PlatformPlansService {
  constructor(private readonly platformDataSource: PlatformDataSourceService) {}

  async list(): Promise<PlatformPlanItem[]> {
    const rows = await this.platformDataSource.query<RawPlanRow[]>(
      `SELECT code, name, max_users, max_invoices_per_month, updated_at
       FROM plans
       ORDER BY CASE code::text WHEN 'free' THEN 0 WHEN 'starter' THEN 1 ELSE 2 END ASC`,
    );
    const priceRows = await this.platformDataSource.query<RawPlanPriceRow[]>(
      `SELECT plan_code, currency, monthly_price
       FROM plan_prices`,
    );
    const pricesByPlan = new Map<PlanCode, RawPlanPriceRow[]>();
    for (const p of priceRows) {
      const list = pricesByPlan.get(p.plan_code) ?? [];
      list.push(p);
      pricesByPlan.set(p.plan_code, list);
    }
    return rows.map((row) => mapPlan(row, pricesByPlan.get(row.code) ?? []));
  }

  async update(
    code: string,
    dto: UpdatePlatformPlanDto,
    actorPlatformUserId: string,
    ip: string | null,
  ): Promise<PlatformPlanItem> {
    if (!VALID_PLAN_CODES.has(code)) {
      throw new NotFoundException('Plan not found');
    }

    if (dto.prices !== undefined) {
      const seen = new Set<string>();
      for (const entry of dto.prices) {
        if (seen.has(entry.currency)) {
          throw new BadRequestException(`Duplicate currency in prices: ${entry.currency}`);
        }
        seen.add(entry.currency);
        if (
          entry.monthlyPrice !== null &&
          getCurrencyFractionDigits(entry.currency) === 0 &&
          entry.monthlyPrice % 100 !== 0
        ) {
          throw new BadRequestException(
            `${entry.currency} uses whole amounts only (no decimal places)`,
          );
        }
      }
      if (!seen.has('USD')) {
        throw new BadRequestException('USD price entry is required and cannot be removed');
      }
    }

    return this.platformDataSource.transaction(async (manager) => {
      const existingRows: RawPlanRow[] = await manager.query(
        `SELECT code, name, max_users, max_invoices_per_month, updated_at
         FROM plans
         WHERE code = $1
         FOR UPDATE`,
        [code],
      );
      if (existingRows.length === 0) {
        throw new NotFoundException('Plan not found');
      }

      const existingPrices: RawPlanPriceRow[] = await manager.query(
        `SELECT plan_code, currency, monthly_price
         FROM plan_prices
         WHERE plan_code = $1`,
        [code],
      );

      const oldPlan = mapPlan(existingRows[0], existingPrices);
      const nextName = dto.name !== undefined ? dto.name : oldPlan.name;
      const nextMaxUsers = dto.maxUsers !== undefined ? dto.maxUsers : oldPlan.maxUsers;
      const nextMaxInvoices =
        dto.maxInvoicesPerMonth !== undefined
          ? dto.maxInvoicesPerMonth
          : oldPlan.maxInvoicesPerMonth;

      const [updatedRows]: [RawPlanRow[], number] = await manager.query(
        `UPDATE plans
         SET name = $2,
             max_users = $3,
             max_invoices_per_month = $4,
             updated_at = now()
         WHERE code = $1
         RETURNING code, name, max_users, max_invoices_per_month, updated_at`,
        [code, nextName, nextMaxUsers, nextMaxInvoices],
      );

      if (dto.prices !== undefined) {
        const keepCurrencies = dto.prices.map((p) => p.currency);
        await manager.query(
          `DELETE FROM plan_prices
           WHERE plan_code = $1
             AND currency <> 'USD'
             AND NOT (currency = ANY($2::text[]))`,
          [code, keepCurrencies],
        );

        for (const entry of dto.prices) {
          await manager.query(
            `INSERT INTO plan_prices (plan_code, currency, monthly_price, updated_at)
             VALUES ($1, $2, $3, now())
             ON CONFLICT (plan_code, currency)
             DO UPDATE SET monthly_price = EXCLUDED.monthly_price, updated_at = now()`,
            [code, entry.currency, entry.monthlyPrice],
          );
        }
      }

      const updatedPrices: RawPlanPriceRow[] = await manager.query(
        `SELECT plan_code, currency, monthly_price
         FROM plan_prices
         WHERE plan_code = $1`,
        [code],
      );

      const newPlan = mapPlan(updatedRows[0], updatedPrices);

      await manager.query(
        `INSERT INTO platform_audit_logs
           (actor_platform_user_id, action, entity_type, entity_id, metadata, ip)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          actorPlatformUserId,
          'platform.plan_updated',
          'plan',
          code,
          JSON.stringify({
            oldValue: {
              name: oldPlan.name,
              prices: oldPlan.prices,
              maxUsers: oldPlan.maxUsers,
              maxInvoicesPerMonth: oldPlan.maxInvoicesPerMonth,
            },
            newValue: {
              name: newPlan.name,
              prices: newPlan.prices,
              maxUsers: newPlan.maxUsers,
              maxInvoicesPerMonth: newPlan.maxInvoicesPerMonth,
            },
          }),
          ip,
        ],
      );

      return newPlan;
    });
  }
}
