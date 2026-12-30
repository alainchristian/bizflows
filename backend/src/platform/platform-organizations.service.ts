import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { getCurrencyFractionDigits } from '../common/intl/reference-data.js';
import type { OrganizationStatusValue } from '../common/organization-status.js';
import {
  computeSubscription,
  type PlanCode,
  type SubscriptionState,
} from '../common/subscription-state.js';
import type {
  RecordSubscriptionPaymentDto,
  SubscriptionPaymentMethod,
} from './dto/record-subscription-payment.dto.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';

export interface PlatformOrganizationListItem {
  id: string;
  name: string;
  countryCode: string;
  baseCurrency: string;
  timezone: string;
  industry: string | null;
  createdAt: string;
  status: OrganizationStatusValue;
  memberCount: number;
  ownerName: string | null;
  ownerEmail: string | null;
  planCode: PlanCode;
  subscriptionState: SubscriptionState;
  trialEndsAt: string | null;
  paidUntil: string | null;
}

export interface PlatformOrganizationMember {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface PlatformSubscriptionPaymentItem {
  id: string;
  organizationId: string;
  planCode: PlanCode;
  currency: string;
  amount: number;
  months: number;
  method: SubscriptionPaymentMethod;
  reference: string;
  periodStart: string;
  periodEnd: string;
  recordedByPlatformUserId: string;
  recordedAt: string;
  cancelledAt: string | null;
  cancelledByPlatformUserId: string | null;
  cancellationReason: string | null;
}

export interface PlatformOrganizationDetail extends PlatformOrganizationListItem {
  suspendedReason: string | null;
  suspendedAt: string | null;
  members: PlatformOrganizationMember[];
  subscriptionPayments: PlatformSubscriptionPaymentItem[];
}

interface RawOrgListRow {
  id: string;
  name: string;
  country_code: string;
  base_currency: string;
  timezone: string;
  industry: string | null;
  created_at: Date | string;
  status: OrganizationStatusValue;
  member_count: string | number;
  owner_name: string | null;
  owner_email: string | null;
  sub_plan_code: PlanCode | null;
  sub_trial_ends_at: Date | string | null;
  sub_paid_until: Date | string | null;
  sub_free_chosen_at: Date | string | null;
  db_now: Date | string;
}

interface RawOrgDetailRow extends RawOrgListRow {
  suspended_reason: string | null;
  suspended_at: Date | string | null;
}

interface RawMemberRow {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  created_at: Date | string;
}

interface RawPaymentRow {
  id: string;
  organization_id: string;
  plan_code: PlanCode;
  currency: string;
  amount: string | number;
  months: number;
  method: SubscriptionPaymentMethod;
  reference: string;
  period_start: Date | string;
  period_end: Date | string;
  recorded_by_platform_user_id: string;
  recorded_at: Date | string;
  previous_plan_code?: PlanCode | null;
  previous_paid_until?: Date | string | null;
  previous_free_chosen_at?: Date | string | null;
  cancelled_at: Date | string | null;
  cancelled_by_platform_user_id: string | null;
  cancellation_reason: string | null;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapListRow(row: RawOrgListRow): PlatformOrganizationListItem {
  const computed = computeSubscription({
    planCode: row.sub_plan_code ?? 'free',
    trialEndsAt: row.sub_trial_ends_at,
    paidUntil: row.sub_paid_until,
    freeChosenAt: row.sub_free_chosen_at,
    now: row.db_now,
  });

  return {
    id: row.id,
    name: row.name,
    countryCode: row.country_code,
    baseCurrency: row.base_currency,
    timezone: row.timezone,
    industry: row.industry,
    createdAt: toIso(row.created_at)!,
    status: row.status === 'suspended' ? 'suspended' : 'active',
    memberCount: Number(row.member_count),
    ownerName: row.owner_name,
    ownerEmail: row.owner_email,
    planCode: computed.effectivePlanCode ?? computed.storedPlanCode,
    subscriptionState: computed.state,
    trialEndsAt: computed.trialEndsAt?.toISOString() ?? null,
    paidUntil: computed.paidUntil?.toISOString() ?? null,
  };
}

function mapPaymentRow(row: RawPaymentRow): PlatformSubscriptionPaymentItem {
  return {
    id: row.id,
    organizationId: row.organization_id,
    planCode: row.plan_code,
    currency: row.currency.trim(),
    amount: Number(row.amount),
    months: Number(row.months),
    method: row.method,
    reference: row.reference,
    periodStart: toIso(row.period_start)!,
    periodEnd: toIso(row.period_end)!,
    recordedByPlatformUserId: row.recorded_by_platform_user_id,
    recordedAt: toIso(row.recorded_at)!,
    cancelledAt: toIso(row.cancelled_at),
    cancelledByPlatformUserId: row.cancelled_by_platform_user_id ?? null,
    cancellationReason: row.cancellation_reason ?? null,
  };
}

@Injectable()
export class PlatformOrganizationsService {
  constructor(private readonly platformDataSource: PlatformDataSourceService) {}

  async list(params: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: OrganizationStatusValue;
  }): Promise<{
    data: PlatformOrganizationListItem[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    summary: { totalOrganizations: number; suspendedOrganizations: number };
  }> {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 25;
    const whereClauses: string[] = [];
    const values: unknown[] = [];

    if (params.search && params.search.length > 0) {
      values.push(`%${params.search}%`);
      whereClauses.push(`o.name ILIKE $${values.length}`);
    }

    if (params.status) {
      values.push(params.status);
      whereClauses.push(`COALESCE(os.status::text, 'active') = $${values.length}`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const countRows = await this.platformDataSource.query<Array<{ total: string }>>(
      `SELECT COUNT(*)::text AS total
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id
       ${whereSql}`,
      values,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const summaryRows = await this.platformDataSource.query<
      Array<{ total_orgs: string; suspended_orgs: string }>
    >(
      `SELECT
         COUNT(*)::text AS total_orgs,
         COUNT(*) FILTER (WHERE os.status = 'suspended')::text AS suspended_orgs
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id`,
    );

    const limitParam = values.length + 1;
    const offsetParam = values.length + 2;
    const rows = await this.platformDataSource.query<RawOrgListRow[]>(
      `SELECT
         o.id,
         o.name,
         o.country_code,
         o.base_currency,
         o.timezone,
         o.industry,
         o.created_at::timestamptz AS created_at,
         COALESCE(os.status::text, 'active') AS status,
         (SELECT COUNT(*) FROM memberships m WHERE m.organization_id = o.id) AS member_count,
         owner_info.full_name AS owner_name,
         owner_info.email AS owner_email,
         sub.plan_code AS sub_plan_code,
         sub.trial_ends_at AS sub_trial_ends_at,
         sub.paid_until AS sub_paid_until,
         sub.free_chosen_at AS sub_free_chosen_at,
         now() AS db_now
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id
       LEFT JOIN subscriptions sub ON sub.organization_id = o.id
       LEFT JOIN LATERAL (
         SELECT u.full_name, u.email
         FROM memberships m
         INNER JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = o.id AND m.role = 'owner'
         ORDER BY m.created_at ASC
         LIMIT 1
       ) owner_info ON true
       ${whereSql}
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT $${limitParam} OFFSET $${offsetParam}`,
      [...values, pageSize, (page - 1) * pageSize],
    );

    return {
      data: rows.map(mapListRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      },
      summary: {
        totalOrganizations: Number(summaryRows[0]?.total_orgs ?? 0),
        suspendedOrganizations: Number(summaryRows[0]?.suspended_orgs ?? 0),
      },
    };
  }

  async findById(organizationId: string): Promise<PlatformOrganizationDetail> {
    const rows = await this.platformDataSource.query<RawOrgDetailRow[]>(
      `SELECT
         o.id,
         o.name,
         o.country_code,
         o.base_currency,
         o.timezone,
         o.industry,
         o.created_at::timestamptz AS created_at,
         COALESCE(os.status::text, 'active') AS status,
         CASE WHEN os.status = 'suspended' THEN os.reason ELSE NULL END AS suspended_reason,
         CASE WHEN os.status = 'suspended' THEN os.changed_at ELSE NULL END AS suspended_at,
         (SELECT COUNT(*) FROM memberships m WHERE m.organization_id = o.id) AS member_count,
         owner_info.full_name AS owner_name,
         owner_info.email AS owner_email,
         sub.plan_code AS sub_plan_code,
         sub.trial_ends_at AS sub_trial_ends_at,
         sub.paid_until AS sub_paid_until,
         sub.free_chosen_at AS sub_free_chosen_at,
         now() AS db_now
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id
       LEFT JOIN subscriptions sub ON sub.organization_id = o.id
       LEFT JOIN LATERAL (
         SELECT u.full_name, u.email
         FROM memberships m
         INNER JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = o.id AND m.role = 'owner'
         ORDER BY m.created_at ASC
         LIMIT 1
       ) owner_info ON true
       WHERE o.id = $1`,
      [organizationId],
    );

    if (rows.length === 0) {
      throw new NotFoundException('Organization not found');
    }

    const memberRows = await this.platformDataSource.query<RawMemberRow[]>(
      `SELECT m.user_id, u.full_name, u.email, m.role::text AS role, m.created_at::timestamptz AS created_at
       FROM memberships m
       INNER JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1
       ORDER BY
         CASE m.role::text WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END ASC,
         m.created_at ASC`,
      [organizationId],
    );

    const paymentRows = await this.platformDataSource.query<RawPaymentRow[]>(
      `SELECT id, organization_id, plan_code, currency, amount, months, method, reference,
              period_start, period_end, recorded_by_platform_user_id, recorded_at,
              cancelled_at, cancelled_by_platform_user_id, cancellation_reason
       FROM subscription_payments
       WHERE organization_id = $1
       ORDER BY recorded_at DESC, id DESC`,
      [organizationId],
    );

    const base = mapListRow(rows[0]);
    return {
      ...base,
      suspendedReason: rows[0].suspended_reason,
      suspendedAt: toIso(rows[0].suspended_at),
      members: memberRows.map((m) => ({
        userId: m.user_id,
        fullName: m.full_name,
        email: m.email,
        role: m.role,
        createdAt: toIso(m.created_at)!,
      })),
      subscriptionPayments: paymentRows.map(mapPaymentRow),
    };
  }

  async suspend(
    organizationId: string,
    reason: string,
    actorPlatformUserId: string,
    ip: string | null,
  ): Promise<PlatformOrganizationDetail> {
    await this.platformDataSource.transaction(async (manager) => {
      const orgRows: Array<{ id: string; name: string }> = await manager.query(
        'SELECT id, name FROM organizations WHERE id = $1',
        [organizationId],
      );
      if (orgRows.length === 0) {
        throw new NotFoundException('Organization not found');
      }

      const updated: Array<{ organization_id: string }> = await manager.query(
        `INSERT INTO organization_status
           (organization_id, status, reason, changed_at, changed_by_platform_user_id)
         VALUES ($1, 'suspended', $2, now(), $3)
         ON CONFLICT (organization_id)
         DO UPDATE SET
           status = 'suspended',
           reason = EXCLUDED.reason,
           changed_at = now(),
           changed_by_platform_user_id = EXCLUDED.changed_by_platform_user_id
         WHERE organization_status.status <> 'suspended'
         RETURNING organization_id`,
        [organizationId, reason, actorPlatformUserId],
      );
      if (updated.length === 0) {
        throw new ConflictException('Organization is already suspended');
      }

      await manager.query(
        `INSERT INTO platform_audit_logs
           (actor_platform_user_id, action, entity_type, entity_id, metadata, ip)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          actorPlatformUserId,
          'platform.organization_suspended',
          'organization',
          organizationId,
          JSON.stringify({ organizationName: orgRows[0].name, reason }),
          ip,
        ],
      );
    });

    return this.findById(organizationId);
  }

  async reactivate(
    organizationId: string,
    actorPlatformUserId: string,
    ip: string | null,
  ): Promise<PlatformOrganizationDetail> {
    await this.platformDataSource.transaction(async (manager) => {
      const orgRows: Array<{ id: string; name: string }> = await manager.query(
        'SELECT id, name FROM organizations WHERE id = $1',
        [organizationId],
      );
      if (orgRows.length === 0) {
        throw new NotFoundException('Organization not found');
      }

      const statusRows: Array<{ status: OrganizationStatusValue; reason: string | null }> =
        await manager.query(
          'SELECT status, reason FROM organization_status WHERE organization_id = $1 FOR UPDATE',
          [organizationId],
        );
      if (statusRows.length === 0 || statusRows[0].status !== 'suspended') {
        throw new ConflictException('Organization is already active');
      }

      const [updatedRows]: [Array<{ organization_id: string }>, number] = await manager.query(
        `UPDATE organization_status
         SET status = 'active',
             reason = NULL,
             changed_at = now(),
             changed_by_platform_user_id = $2
         WHERE organization_id = $1
           AND status = 'suspended'
         RETURNING organization_id`,
        [organizationId, actorPlatformUserId],
      );
      if (updatedRows.length === 0) {
        throw new ConflictException('Organization is already active');
      }

      await manager.query(
        `INSERT INTO platform_audit_logs
           (actor_platform_user_id, action, entity_type, entity_id, metadata, ip)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          actorPlatformUserId,
          'platform.organization_reactivated',
          'organization',
          organizationId,
          JSON.stringify({
            organizationName: orgRows[0].name,
            previousReason: statusRows[0].reason,
          }),
          ip,
        ],
      );
    });

    return this.findById(organizationId);
  }

  async recordPayment(
    organizationId: string,
    dto: RecordSubscriptionPaymentDto,
    actorPlatformUserId: string,
    ip: string | null,
  ): Promise<{ payment: PlatformSubscriptionPaymentItem; organization: PlatformOrganizationDetail }> {
    const payment = await this.platformDataSource.transaction(async (manager) => {
      const orgRows: Array<{ id: string; name: string }> = await manager.query(
        'SELECT id, name FROM organizations WHERE id = $1',
        [organizationId],
      );
      if (orgRows.length === 0) {
        throw new NotFoundException('Organization not found');
      }

      if (getCurrencyFractionDigits(dto.currency) === 0 && dto.amount % 100 !== 0) {
        throw new BadRequestException(
          `${dto.currency} uses whole amounts only (no decimal places)`,
        );
      }

      const planRows: Array<{ code: PlanCode }> = await manager.query(
        'SELECT code FROM plans WHERE code = $1',
        [dto.planCode],
      );
      if (planRows.length === 0) {
        throw new NotFoundException('Plan not found');
      }

      const priceRows: Array<{ monthly_price: string | number | null }> = await manager.query(
        'SELECT monthly_price FROM plan_prices WHERE plan_code = $1 AND currency = $2',
        [dto.planCode, dto.currency],
      );
      const rawUnitPrice = priceRows[0]?.monthly_price ?? null;
      if (rawUnitPrice === null) {
        throw new ConflictException(
          `The ${dto.planCode} plan does not have a ${dto.currency} price configured`,
        );
      }
      const unitPrice = Number(rawUnitPrice);

      // Lock the subscription row to serialize concurrent payments for this org.
      const subRows: Array<{
        plan_code: PlanCode;
        trial_ends_at: Date | string | null;
        paid_until: Date | string | null;
        free_chosen_at: Date | string | null;
        db_now: Date | string;
      }> = await manager.query(
        `SELECT plan_code, trial_ends_at, paid_until, free_chosen_at, now() AS db_now
         FROM subscriptions
         WHERE organization_id = $1
         FOR UPDATE`,
        [organizationId],
      );
      if (subRows.length === 0) {
        throw new NotFoundException('Organization subscription not found');
      }

      const sub = subRows[0];
      const dbNow = sub.db_now instanceof Date ? sub.db_now : new Date(sub.db_now);
      const currentPaidUntil = sub.paid_until
        ? sub.paid_until instanceof Date
          ? sub.paid_until
          : new Date(sub.paid_until)
        : null;

      // T1: While paid_until is in the future, a payment for a different plan is refused (409).
      // Checked under the FOR UPDATE lock so parallel payments for two different plans serialize.
      if (
        currentPaidUntil !== null &&
        currentPaidUntil.getTime() > dbNow.getTime() &&
        sub.plan_code !== dto.planCode
      ) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'PLAN_CHANGE_NOT_ALLOWED',
          currentPlan: sub.plan_code,
          paidUntil: currentPaidUntil.toISOString(),
          message: `Cannot change plan from ${sub.plan_code} to ${dto.planCode} while paid through ${currentPaidUntil.toISOString()}. Plan changes are only allowed at renewal.`,
        });
      }

      // T2: Period starts at the latest of now(), paid_until, and trial_ends_at.
      // R2: Compute recorded_at AFTER acquiring the FOR UPDATE lock using
      // clock_timestamp() strictly greater than any prior payment for this org,
      // so concurrent payments are always ordered in exact application order.
      const periodRows: Array<{
        period_start: Date | string;
        period_end: Date | string;
        applied_at: Date | string;
      }> = await manager.query(
        `SELECT
           GREATEST(now(), COALESCE($1::timestamptz, now()), COALESCE($2::timestamptz, now())) AS period_start,
           GREATEST(now(), COALESCE($1::timestamptz, now()), COALESCE($2::timestamptz, now())) + make_interval(months => $3) AS period_end,
           GREATEST(
             clock_timestamp(),
             COALESCE(
               (SELECT MAX(recorded_at) + interval '1 microsecond'
                FROM subscription_payments
                WHERE organization_id = $4),
               clock_timestamp()
             )
           ) AS applied_at`,
        [sub.paid_until, sub.trial_ends_at, dto.months, organizationId],
      );
      const periodStart = periodRows[0].period_start;
      const periodEnd = periodRows[0].period_end;
      const appliedAt = periodRows[0].applied_at;

      let insertedRows: RawPaymentRow[];
      try {
        insertedRows = await manager.query(
          `INSERT INTO subscription_payments
             (organization_id, plan_code, currency, amount, months, method, reference,
              period_start, period_end, recorded_by_platform_user_id, recorded_at,
              previous_plan_code, previous_paid_until, previous_free_chosen_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           RETURNING id, organization_id, plan_code, currency, amount, months, method, reference,
                     period_start, period_end, recorded_by_platform_user_id, recorded_at,
                     cancelled_at, cancelled_by_platform_user_id, cancellation_reason`,
          [
            organizationId,
            dto.planCode,
            dto.currency,
            dto.amount,
            dto.months,
            dto.method,
            dto.reference,
            periodStart,
            periodEnd,
            actorPlatformUserId,
            appliedAt,
            sub.plan_code,
            sub.paid_until,
            sub.free_chosen_at,
          ],
        );
      } catch (err: unknown) {
        const pgCode =
          typeof err === 'object' && err !== null && 'code' in err
            ? (err as { code?: string }).code
            : undefined;
        if (pgCode === '23505') {
          throw new ConflictException(
            'A payment with this reference has already been recorded for this organization',
          );
        }
        throw err;
      }

      // Plan change applies at once, no proration.
      await manager.query(
        `UPDATE subscriptions
         SET plan_code = $2,
             paid_until = $3,
             free_chosen_at = NULL,
             updated_at = now()
         WHERE organization_id = $1`,
        [organizationId, dto.planCode, periodEnd],
      );

      const expectedAmount = unitPrice * dto.months;
      const amountMismatch = dto.amount !== expectedAmount;
      const recordedPayment = mapPaymentRow(insertedRows[0]);

      await manager.query(
        `INSERT INTO platform_audit_logs
           (actor_platform_user_id, action, entity_type, entity_id, metadata, ip)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          actorPlatformUserId,
          'platform.subscription_payment_recorded',
          'organization',
          organizationId,
          JSON.stringify({
            organizationName: orgRows[0].name,
            paymentId: recordedPayment.id,
            planCode: dto.planCode,
            currency: dto.currency,
            months: dto.months,
            method: dto.method,
            reference: dto.reference,
            amount: dto.amount,
            expectedAmount,
            amountMismatch,
            periodStart: recordedPayment.periodStart,
            periodEnd: recordedPayment.periodEnd,
          }),
          ip,
        ],
      );

      return recordedPayment;
    });

    const organization = await this.findById(organizationId);
    return { payment, organization };
  }

  async cancelPayment(
    organizationId: string,
    paymentId: string,
    reason: string,
    actorPlatformUserId: string,
    ip: string | null,
  ): Promise<{ payment: PlatformSubscriptionPaymentItem; organization: PlatformOrganizationDetail }> {
    const payment = await this.platformDataSource.transaction(async (manager) => {
      const orgRows: Array<{ id: string; name: string }> = await manager.query(
        'SELECT id, name FROM organizations WHERE id = $1',
        [organizationId],
      );
      if (orgRows.length === 0) {
        throw new NotFoundException('Organization not found');
      }

      // Lock the subscription row (same lock as recordPayment) to serialize
      // simultaneous cancellations and races between cancel and new payments.
      const subRows: Array<{
        plan_code: PlanCode;
        trial_ends_at: Date | string | null;
        paid_until: Date | string | null;
        free_chosen_at: Date | string | null;
      }> = await manager.query(
        `SELECT plan_code, trial_ends_at, paid_until, free_chosen_at
         FROM subscriptions
         WHERE organization_id = $1
         FOR UPDATE`,
        [organizationId],
      );
      if (subRows.length === 0) {
        throw new NotFoundException('Organization subscription not found');
      }
      const sub = subRows[0];

      const paymentRows: RawPaymentRow[] = await manager.query(
        `SELECT id, organization_id, plan_code, currency, amount, months, method, reference,
                period_start, period_end, recorded_by_platform_user_id, recorded_at,
                previous_plan_code, previous_paid_until, previous_free_chosen_at,
                cancelled_at, cancelled_by_platform_user_id, cancellation_reason
         FROM subscription_payments
         WHERE id = $1 AND organization_id = $2`,
        [paymentId, organizationId],
      );
      if (paymentRows.length === 0) {
        throw new NotFoundException('Subscription payment not found');
      }
      const target = paymentRows[0];

      if (target.cancelled_at !== null) {
        throw new ConflictException('This subscription payment has already been cancelled');
      }

      // Only the most recent payment that is not already cancelled can be cancelled.
      const latestRows: Array<{ id: string }> = await manager.query(
        `SELECT id
         FROM subscription_payments
         WHERE organization_id = $1 AND cancelled_at IS NULL
         ORDER BY recorded_at DESC, id DESC
         LIMIT 1`,
        [organizationId],
      );
      if (latestRows.length === 0 || latestRows[0].id !== target.id) {
        throw new ConflictException(
          'Only the most recent active subscription payment can be cancelled',
        );
      }

      // Legacy payments recorded before previous-state tracking cannot be rolled back automatically.
      if (!target.previous_plan_code) {
        throw new ConflictException(
          'This payment was recorded before cancellation support was added and cannot be cancelled because its previous subscription state was not recorded',
        );
      }

      // Refuse if the subscription no longer matches what this payment set
      // (e.g. the business chose Free after the paid period lapsed).
      const expectedPaidUntilIso = toIso(target.period_end);
      const currentPaidUntilIso = toIso(sub.paid_until);
      if (
        sub.plan_code !== target.plan_code ||
        currentPaidUntilIso !== expectedPaidUntilIso ||
        sub.free_chosen_at !== null
      ) {
        throw new ConflictException(
          'Cannot cancel this payment because the subscription has changed since the payment was recorded',
        );
      }

      const [updatedPaymentRows]: [RawPaymentRow[], number] = await manager.query(
        `UPDATE subscription_payments
         SET cancelled_at = now(),
             cancelled_by_platform_user_id = $2,
             cancellation_reason = $3
         WHERE id = $1 AND cancelled_at IS NULL
         RETURNING id, organization_id, plan_code, currency, amount, months, method, reference,
                   period_start, period_end, recorded_by_platform_user_id, recorded_at,
                   cancelled_at, cancelled_by_platform_user_id, cancellation_reason`,
        [paymentId, actorPlatformUserId, reason],
      );
      if (updatedPaymentRows.length === 0) {
        throw new ConflictException('This subscription payment has already been cancelled');
      }

      await manager.query(
        `UPDATE subscriptions
         SET plan_code = $2,
             paid_until = $3,
             free_chosen_at = $4,
             updated_at = now()
         WHERE organization_id = $1`,
        [
          organizationId,
          target.previous_plan_code,
          target.previous_paid_until ?? null,
          target.previous_free_chosen_at ?? null,
        ],
      );

      const cancelledPayment = mapPaymentRow(updatedPaymentRows[0]);

      await manager.query(
        `INSERT INTO platform_audit_logs
           (actor_platform_user_id, action, entity_type, entity_id, metadata, ip)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          actorPlatformUserId,
          'platform.subscription_payment_cancelled',
          'organization',
          organizationId,
          JSON.stringify({
            organizationName: orgRows[0].name,
            paymentId: cancelledPayment.id,
            reference: cancelledPayment.reference,
            planCode: cancelledPayment.planCode,
            currency: cancelledPayment.currency,
            amount: cancelledPayment.amount,
            months: cancelledPayment.months,
            reason,
            restoredPlanCode: target.previous_plan_code,
            restoredPaidUntil: toIso(target.previous_paid_until ?? null),
            restoredFreeChosenAt: toIso(target.previous_free_chosen_at ?? null),
          }),
          ip,
        ],
      );

      return cancelledPayment;
    });

    const organization = await this.findById(organizationId);
    return { payment, organization };
  }
}
