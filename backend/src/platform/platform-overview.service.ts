import { Injectable } from '@nestjs/common';
import type { OrganizationStatusValue } from '../common/organization-status.js';
import {
  buildEffectivePlanSql,
  buildSubscriptionStateSql,
  type PlanCode,
  type SubscriptionState,
} from '../common/subscription-state.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';

export interface PlatformOverviewRevenueMonth {
  month: string; // YYYY-MM (UTC)
  totalsByCurrency: Record<string, { amount: number; paymentCount: number }>;
}

export interface PlatformOverviewExpiringBusiness {
  organizationId: string;
  organizationName: string;
  status: OrganizationStatusValue;
  subscriptionState: SubscriptionState;
  planCode: PlanCode;
  endingKind: 'trial' | 'paid';
  endsAt: string;
}

export interface PlatformOverviewResponse {
  businesses: {
    total: number;
    suspended: number;
    bySubscriptionState: Record<SubscriptionState, number>;
    byPlan: Record<PlanCode, number>;
  };
  revenueLast12MonthsUtc: {
    currencies: string[];
    months: PlatformOverviewRevenueMonth[];
  };
  expiringNext14Days: PlatformOverviewExpiringBusiness[];
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

@Injectable()
export class PlatformOverviewService {
  constructor(private readonly platformDataSource: PlatformDataSourceService) {}

  async getOverview(): Promise<PlatformOverviewResponse> {
    const stateSql = buildSubscriptionStateSql('sub');
    const planSql = buildEffectivePlanSql('sub');

    const [summaryRows, stateRows, planRows, revenueRows, expiringRows] = await Promise.all([
      this.platformDataSource.query<Array<{ total: number; suspended: number }>>(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE os.status = 'suspended')::int AS suspended
         FROM organizations o
         LEFT JOIN organization_status os ON os.organization_id = o.id`,
      ),
      this.platformDataSource.query<Array<{ state: SubscriptionState; count: number }>>(
        `SELECT
           ${stateSql} AS state,
           COUNT(*)::int AS count
         FROM organizations o
         LEFT JOIN subscriptions sub ON sub.organization_id = o.id
         GROUP BY 1`,
      ),
      this.platformDataSource.query<Array<{ plan_code: PlanCode; count: number }>>(
        `SELECT
           ${planSql} AS plan_code,
           COUNT(*)::int AS count
         FROM organizations o
         LEFT JOIN subscriptions sub ON sub.organization_id = o.id
         GROUP BY 1`,
      ),
      this.platformDataSource.query<
        Array<{
          month: string;
          currency: string | null;
          total_amount: string;
          payment_count: number;
        }>
      >(
        `WITH months AS (
           SELECT generate_series(
             date_trunc('month', now() AT TIME ZONE 'UTC') - interval '11 months',
             date_trunc('month', now() AT TIME ZONE 'UTC'),
             interval '1 month'
           ) AS month_start_utc
         ),
         agg AS (
           SELECT
             date_trunc('month', recorded_at AT TIME ZONE 'UTC') AS month_start_utc,
             trim(currency) AS currency,
             SUM(amount)::bigint AS total_amount,
             COUNT(*)::int AS payment_count
           FROM subscription_payments
           WHERE cancelled_at IS NULL
             AND recorded_at >= (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '11 months') AT TIME ZONE 'UTC'
             AND recorded_at < (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC'
           GROUP BY 1, 2
         )
         SELECT
           to_char(m.month_start_utc, 'YYYY-MM') AS month,
           a.currency,
           COALESCE(a.total_amount, 0)::text AS total_amount,
           COALESCE(a.payment_count, 0)::int AS payment_count
         FROM months m
         LEFT JOIN agg a ON a.month_start_utc = m.month_start_utc
         ORDER BY m.month_start_utc ASC, a.currency ASC`,
      ),
      this.platformDataSource.query<
        Array<{
          organization_id: string;
          organization_name: string;
          status: OrganizationStatusValue;
          subscription_state: SubscriptionState;
          plan_code: PlanCode;
          ending_kind: 'trial' | 'paid';
          ends_at: Date | string;
        }>
      >(
        `WITH expiring AS (
           SELECT
             o.id AS organization_id,
             o.name AS organization_name,
             COALESCE(os.status::text, 'active') AS status,
             ${stateSql} AS subscription_state,
             ${planSql} AS plan_code,
             CASE
               WHEN sub.paid_until IS NOT NULL
                    AND (sub.trial_ends_at IS NULL OR sub.paid_until > sub.trial_ends_at)
                 THEN sub.paid_until
               ELSE sub.trial_ends_at
             END AS ends_at,
             CASE
               WHEN sub.paid_until IS NOT NULL
                    AND (sub.trial_ends_at IS NULL OR sub.paid_until > sub.trial_ends_at)
                 THEN 'paid'
               ELSE 'trial'
             END AS ending_kind
           FROM organizations o
           LEFT JOIN organization_status os ON os.organization_id = o.id
           INNER JOIN subscriptions sub ON sub.organization_id = o.id
         )
         SELECT
           organization_id,
           organization_name,
           status,
           subscription_state,
           plan_code,
           ending_kind,
           ends_at
         FROM expiring
         WHERE ends_at IS NOT NULL
           AND ends_at > now()
           AND ends_at <= now() + interval '14 days'
         ORDER BY ends_at ASC, organization_id ASC`,
      ),
    ]);

    const bySubscriptionState: Record<SubscriptionState, number> = {
      trialing: 0,
      active: 0,
      free: 0,
      expired: 0,
    };
    for (const row of stateRows) {
      bySubscriptionState[row.state] = Number(row.count);
    }

    const byPlan: Record<PlanCode, number> = {
      free: 0,
      starter: 0,
      business: 0,
    };
    for (const row of planRows) {
      byPlan[row.plan_code] = Number(row.count);
    }

    const currencySet = new Set<string>();
    const monthMap = new Map<string, PlatformOverviewRevenueMonth>();
    for (const row of revenueRows) {
      let entry = monthMap.get(row.month);
      if (!entry) {
        entry = { month: row.month, totalsByCurrency: {} };
        monthMap.set(row.month, entry);
      }
      if (row.currency) {
        currencySet.add(row.currency);
        entry.totalsByCurrency[row.currency] = {
          amount: Number(row.total_amount),
          paymentCount: Number(row.payment_count),
        };
      }
    }

    const currencies = [...currencySet].sort();
    const months = [...monthMap.values()];

    return {
      businesses: {
        total: Number(summaryRows[0]?.total ?? 0),
        suspended: Number(summaryRows[0]?.suspended ?? 0),
        bySubscriptionState,
        byPlan,
      },
      revenueLast12MonthsUtc: {
        currencies,
        months,
      },
      expiringNext14Days: expiringRows.map((row) => ({
        organizationId: row.organization_id,
        organizationName: row.organization_name,
        status: row.status === 'suspended' ? 'suspended' : 'active',
        subscriptionState: row.subscription_state,
        planCode: row.plan_code,
        endingKind: row.ending_kind,
        endsAt: toIso(row.ends_at),
      })),
    };
  }
}
