import { Injectable, NotFoundException } from '@nestjs/common';
import type { PlanCode } from '../common/subscription-state.js';
import { UpdatePlatformPlanDto } from './dto/update-platform-plan.dto.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';

export interface PlatformPlanItem {
  code: PlanCode;
  name: string;
  monthlyPriceRwf: number | null;
  monthlyPriceUsd: number | null;
  maxUsers: number | null;
  maxInvoicesPerMonth: number | null;
  updatedAt: string;
}

interface RawPlanRow {
  code: PlanCode;
  name: string;
  monthly_price_rwf: number | null;
  monthly_price_usd: number | null;
  max_users: number | null;
  max_invoices_per_month: number | null;
  updated_at: Date | string;
}

const VALID_PLAN_CODES = new Set<string>(['free', 'starter', 'business']);

function mapPlan(row: RawPlanRow): PlatformPlanItem {
  return {
    code: row.code,
    name: row.name,
    monthlyPriceRwf: row.monthly_price_rwf,
    monthlyPriceUsd: row.monthly_price_usd,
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
      `SELECT code, name, monthly_price_rwf, monthly_price_usd, max_users, max_invoices_per_month, updated_at
       FROM plans
       ORDER BY CASE code::text WHEN 'free' THEN 0 WHEN 'starter' THEN 1 ELSE 2 END ASC`,
    );
    return rows.map(mapPlan);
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

    return this.platformDataSource.transaction(async (manager) => {
      const existingRows: RawPlanRow[] = await manager.query(
        `SELECT code, name, monthly_price_rwf, monthly_price_usd, max_users, max_invoices_per_month, updated_at
         FROM plans
         WHERE code = $1
         FOR UPDATE`,
        [code],
      );
      if (existingRows.length === 0) {
        throw new NotFoundException('Plan not found');
      }

      const oldPlan = mapPlan(existingRows[0]);
      const nextName = dto.name !== undefined ? dto.name : oldPlan.name;
      const nextPriceRwf =
        dto.monthlyPriceRwf !== undefined ? dto.monthlyPriceRwf : oldPlan.monthlyPriceRwf;
      const nextPriceUsd =
        dto.monthlyPriceUsd !== undefined ? dto.monthlyPriceUsd : oldPlan.monthlyPriceUsd;
      const nextMaxUsers = dto.maxUsers !== undefined ? dto.maxUsers : oldPlan.maxUsers;
      const nextMaxInvoices =
        dto.maxInvoicesPerMonth !== undefined
          ? dto.maxInvoicesPerMonth
          : oldPlan.maxInvoicesPerMonth;

      const [updatedRows]: [RawPlanRow[], number] = await manager.query(
        `UPDATE plans
         SET name = $2,
             monthly_price_rwf = $3,
             monthly_price_usd = $4,
             max_users = $5,
             max_invoices_per_month = $6,
             updated_at = now()
         WHERE code = $1
         RETURNING code, name, monthly_price_rwf, monthly_price_usd, max_users, max_invoices_per_month, updated_at`,
        [code, nextName, nextPriceRwf, nextPriceUsd, nextMaxUsers, nextMaxInvoices],
      );

      const newPlan = mapPlan(updatedRows[0]);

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
              monthlyPriceRwf: oldPlan.monthlyPriceRwf,
              monthlyPriceUsd: oldPlan.monthlyPriceUsd,
              maxUsers: oldPlan.maxUsers,
              maxInvoicesPerMonth: oldPlan.maxInvoicesPerMonth,
            },
            newValue: {
              name: newPlan.name,
              monthlyPriceRwf: newPlan.monthlyPriceRwf,
              monthlyPriceUsd: newPlan.monthlyPriceUsd,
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
