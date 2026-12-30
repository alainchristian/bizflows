import { ForbiddenException, SetMetadata } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export type PlanCode = 'free' | 'starter' | 'business';
export type SubscriptionState = 'trialing' | 'active' | 'free' | 'expired';

export const GRACE_PERIOD_DAYS = 7;
export const GRACE_PERIOD_MS = GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;

/**
 * SQL CASE expression mirroring `computeSubscription()`'s state rules verbatim
 * so database-level aggregations (e.g. GET /platform/overview) use the exact
 * same single definition as per-row TypeScript computation.
 */
export function buildSubscriptionStateSql(alias = 'sub'): string {
  return `CASE
    WHEN ${alias}.trial_ends_at IS NOT NULL AND now() < ${alias}.trial_ends_at THEN 'trialing'
    WHEN ${alias}.paid_until IS NOT NULL AND now() <= ${alias}.paid_until + interval '${GRACE_PERIOD_DAYS} days' THEN 'active'
    WHEN ${alias}.free_chosen_at IS NOT NULL THEN 'free'
    ELSE 'expired'
  END`;
}

/**
 * SQL CASE expression mirroring `effectivePlanCode ?? storedPlanCode` from
 * `computeSubscription()`.
 */
export function buildEffectivePlanSql(alias = 'sub'): string {
  return `CASE
    WHEN ${alias}.trial_ends_at IS NOT NULL AND now() < ${alias}.trial_ends_at THEN 'business'
    WHEN ${alias}.paid_until IS NOT NULL AND now() <= ${alias}.paid_until + interval '${GRACE_PERIOD_DAYS} days' THEN ${alias}.plan_code::text
    WHEN ${alias}.free_chosen_at IS NOT NULL THEN 'free'
    ELSE COALESCE(${alias}.plan_code::text, 'free')
  END`;
}

export const SUBSCRIPTION_REQUIRED_CODE = 'SUBSCRIPTION_REQUIRED';
export const SUBSCRIPTION_REQUIRED_MESSAGE =
  'Your trial or subscription has expired. You can view and download records, or switch to the Free plan.';

export const PLAN_LIMIT_REACHED_CODE = 'PLAN_LIMIT_REACHED';
export const OWNER_HAS_SUSPENDED_ORGANIZATION_CODE = 'OWNER_HAS_SUSPENDED_ORGANIZATION';

export const ALLOW_WHEN_EXPIRED_KEY = 'allowWhenExpired';
export const AllowWhenExpired = () => SetMetadata(ALLOW_WHEN_EXPIRED_KEY, true);

export interface SubscriptionRow {
  plan_code: PlanCode;
  trial_ends_at: Date | string | null;
  paid_until: Date | string | null;
  free_chosen_at: Date | string | null;
  db_now: Date | string;
}

export interface PlanLimits {
  planCode: PlanCode;
  planName: string;
  maxUsers: number | null;
  maxInvoicesPerMonth: number | null;
}

export interface ComputedSubscription {
  state: SubscriptionState;
  storedPlanCode: PlanCode;
  effectivePlanCode: PlanCode | null;
  trialEndsAt: Date | null;
  paidUntil: Date | null;
  graceEndsAt: Date | null;
  freeChosenAt: Date | null;
  daysLeft: number | null;
  inGracePeriod: boolean;
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

export function computeSubscription(row: {
  planCode: PlanCode;
  trialEndsAt: Date | string | null;
  paidUntil: Date | string | null;
  freeChosenAt: Date | string | null;
  now?: Date | string;
}): ComputedSubscription {
  const now = toDate(row.now) ?? new Date();
  const trialEndsAt = toDate(row.trialEndsAt);
  const paidUntil = toDate(row.paidUntil);
  const freeChosenAt = toDate(row.freeChosenAt);
  const graceEndsAt = paidUntil ? new Date(paidUntil.getTime() + GRACE_PERIOD_MS) : null;

  // Trial keeps Business limits to the very end, even if a payment has been
  // recorded ahead of time; paid months start when the trial ends.
  if (trialEndsAt && now.getTime() < trialEndsAt.getTime()) {
    const daysLeft = Math.max(
      0,
      Math.ceil((trialEndsAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)),
    );
    return {
      state: 'trialing',
      storedPlanCode: row.planCode,
      effectivePlanCode: 'business',
      trialEndsAt,
      paidUntil,
      graceEndsAt,
      freeChosenAt,
      daysLeft,
      inGracePeriod: false,
    };
  }

  if (paidUntil && graceEndsAt && now.getTime() <= graceEndsAt.getTime()) {
    const inGracePeriod = now.getTime() > paidUntil.getTime();
    const targetMs = inGracePeriod ? graceEndsAt.getTime() : paidUntil.getTime();
    const daysLeft = Math.max(0, Math.ceil((targetMs - now.getTime()) / (24 * 60 * 60 * 1000)));
    return {
      state: 'active',
      storedPlanCode: row.planCode,
      effectivePlanCode: row.planCode,
      trialEndsAt,
      paidUntil,
      graceEndsAt,
      freeChosenAt,
      daysLeft,
      inGracePeriod,
    };
  }

  if (freeChosenAt) {
    return {
      state: 'free',
      storedPlanCode: 'free',
      effectivePlanCode: 'free',
      trialEndsAt,
      paidUntil,
      graceEndsAt,
      freeChosenAt,
      daysLeft: null,
      inGracePeriod: false,
    };
  }

  return {
    state: 'expired',
    storedPlanCode: row.planCode,
    effectivePlanCode: null,
    trialEndsAt,
    paidUntil,
    graceEndsAt,
    freeChosenAt,
    daysLeft: 0,
    inGracePeriod: false,
  };
}

export async function readOrganizationSubscription(
  manager: EntityManager,
  organizationId: string,
): Promise<ComputedSubscription> {
  const rows: SubscriptionRow[] = await manager.query(
    `SELECT plan_code, trial_ends_at, paid_until, free_chosen_at, now() AS db_now
     FROM subscriptions
     WHERE organization_id = $1`,
    [organizationId],
  );
  if (rows.length === 0) {
    return computeSubscription({
      planCode: 'free',
      trialEndsAt: null,
      paidUntil: null,
      freeChosenAt: null,
    });
  }
  const r = rows[0];
  return computeSubscription({
    planCode: r.plan_code,
    trialEndsAt: r.trial_ends_at,
    paidUntil: r.paid_until,
    freeChosenAt: r.free_chosen_at,
    now: r.db_now,
  });
}

export function createSubscriptionRequiredException(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    code: SUBSCRIPTION_REQUIRED_CODE,
    message: SUBSCRIPTION_REQUIRED_MESSAGE,
  });
}

export async function assertOrganizationSubscriptionActive(
  manager: EntityManager,
  organizationId: string,
): Promise<ComputedSubscription> {
  const sub = await readOrganizationSubscription(manager, organizationId);
  if (sub.state === 'expired') {
    throw createSubscriptionRequiredException();
  }
  return sub;
}

export async function getEffectivePlanLimits(
  manager: EntityManager,
  organizationId: string,
): Promise<{ subscription: ComputedSubscription; limits: PlanLimits | null }> {
  const subscription = await readOrganizationSubscription(manager, organizationId);
  if (!subscription.effectivePlanCode) {
    return { subscription, limits: null };
  }
  const rows: Array<{
    code: PlanCode;
    name: string;
    max_users: number | null;
    max_invoices_per_month: number | null;
  }> = await manager.query(
    `SELECT code, name, max_users, max_invoices_per_month
     FROM plans
     WHERE code = $1`,
    [subscription.effectivePlanCode],
  );
  if (rows.length === 0) {
    return { subscription, limits: null };
  }
  return {
    subscription,
    limits: {
      planCode: rows[0].code,
      planName: rows[0].name,
      maxUsers: rows[0].max_users,
      maxInvoicesPerMonth: rows[0].max_invoices_per_month,
    },
  };
}

export function createPlanLimitReachedException(
  resource: 'users' | 'invoices',
  limit: number,
  current: number,
  customMessage?: string,
): ForbiddenException {
  const label =
    resource === 'users'
      ? `Your current plan allows up to ${limit} user${limit === 1 ? '' : 's'} (currently ${current}).`
      : `Your current plan allows up to ${limit} invoice${limit === 1 ? '' : 's'} per month (currently ${current}).`;
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    code: PLAN_LIMIT_REACHED_CODE,
    resource,
    limit,
    current,
    message: customMessage ?? `${label} Upgrade your plan on the Plan & billing page.`,
  });
}
