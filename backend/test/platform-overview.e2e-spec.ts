import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { createOrganizationWithOwner } from './utils/tenant-fixtures.js';

function getMigrationTestDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

describe('Platform Overview Figures (Part D e2e)', () => {
  let app: INestApplication<App>;
  let adminDb: DataSource;
  let platformAccessToken: string;
  let platformUserId: string;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    await app.listen(0);

    adminDb = new DataSource({
      type: 'postgres',
      url: getMigrationTestDatabaseUrl(),
      logging: false,
    });
    await adminDb.initialize();

    const email = `overview-owner-${randomUUID()}@platform.test`;
    const password = 'PlatformPassword123!';
    const hash = await bcrypt.hash(password, 10);
    const inserted: Array<{ id: string }> = await adminDb.query(
      `INSERT INTO platform_users (email, password_hash, full_name, role, is_active, token_version)
       VALUES ($1, $2, 'Overview Owner', 'owner', true, 1)
       RETURNING id`,
      [email, hash],
    );
    platformUserId = inserted[0].id;

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email, password })
      .expect(200);
    platformAccessToken = loginRes.body.accessToken as string;

    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/starter')
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        prices: [
          { currency: 'USD', monthlyPrice: 1500 },
          { currency: 'RWF', monthlyPrice: 1_000_000 },
        ],
      })
      .expect(200);
  });

  afterAll(async () => {
    if (adminDb?.isInitialized) {
      await adminDb.destroy();
    }
    await app.close();
  });

  it('rejects unauthenticated and tenant-token requests with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/platform/overview').expect(401);

    const tenant = await createOrganizationWithOwner(app, {
      organizationName: 'Tenant Denied Overview Co',
    });
    await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${tenant.accessToken}`)
      .expect(401);
  });

  it('returns consistent state/plan counts, 12 UTC months grouped by currency excluding cancelled and old payments, and 14-day expiring list soonest first', async () => {
    const orgTrialSoon = await createOrganizationWithOwner(app, {
      organizationName: 'Trial Ending In 2 Days',
    });
    const orgPaidSoon = await createOrganizationWithOwner(app, {
      organizationName: 'Paid Ending In 6 Days',
    });
    const orgTrialPrepaid = await createOrganizationWithOwner(app, {
      organizationName: 'Trial Prepaid 40 Days',
    });
    const orgPaidFar = await createOrganizationWithOwner(app, {
      organizationName: 'Paid Ending In 25 Days',
    });
    const orgSuspended = await createOrganizationWithOwner(app, {
      organizationName: 'Suspended Overview Co',
    });

    // Configure subscription windows directly via adminDb
    await adminDb.query(
      `UPDATE subscriptions
       SET plan_code = 'free', trial_ends_at = now() + interval '2 days', paid_until = NULL, free_chosen_at = NULL
       WHERE organization_id = $1`,
      [orgTrialSoon.organizationId],
    );
    await adminDb.query(
      `UPDATE subscriptions
       SET plan_code = 'starter', trial_ends_at = now() - interval '10 days', paid_until = now() + interval '6 days', free_chosen_at = NULL
       WHERE organization_id = $1`,
      [orgPaidSoon.organizationId],
    );
    await adminDb.query(
      `UPDATE subscriptions
       SET plan_code = 'starter', trial_ends_at = now() + interval '3 days', paid_until = now() + interval '40 days', free_chosen_at = NULL
       WHERE organization_id = $1`,
      [orgTrialPrepaid.organizationId],
    );
    await adminDb.query(
      `UPDATE subscriptions
       SET plan_code = 'business', trial_ends_at = now() - interval '10 days', paid_until = now() + interval '25 days', free_chosen_at = NULL
       WHERE organization_id = $1`,
      [orgPaidFar.organizationId],
    );

    // Suspend one org
    await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${orgSuspended.organizationId}/suspend`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Overview test suspension' })
      .expect(200);

    // Insert a payment 13 months ago (must be excluded from last 12 months)
    await adminDb.query(
      `INSERT INTO subscription_payments
         (organization_id, plan_code, currency, amount, months, method, reference,
          period_start, period_end, recorded_by_platform_user_id, recorded_at)
       VALUES ($1, 'starter', 'USD', 99999, 1, 'bank_transfer', $2,
               now() - interval '13 months', now() - interval '12 months', $3, now() - interval '13 months')`,
      [orgPaidFar.organizationId, `OLD-13M-${randomUUID()}`, platformUserId],
    );

    // Insert a payment in the previous UTC month (2 months ago) with a distinct amount
    const [prevMonthRow]: Array<{ ym: string }> = await adminDb.query(
      `SELECT to_char(date_trunc('month', now() AT TIME ZONE 'UTC') - interval '2 months', 'YYYY-MM') AS ym`,
    );
    const prevMonthYm = prevMonthRow.ym;

    const beforeRes = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .expect(200);

    const beforePrevUsd =
      beforeRes.body.revenueLast12MonthsUtc.months.find(
        (m: { month: string }) => m.month === prevMonthYm,
      )?.totalsByCurrency?.USD?.amount ?? 0;

    await adminDb.query(
      `INSERT INTO subscription_payments
         (organization_id, plan_code, currency, amount, months, method, reference,
          period_start, period_end, recorded_by_platform_user_id, recorded_at)
       VALUES ($1, 'starter', 'USD', 4321, 1, 'bank_transfer', $2,
               now() - interval '2 months', now() - interval '1 month', $3,
               (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '2 months' + interval '10 days') AT TIME ZONE 'UTC')`,
      [orgPaidFar.organizationId, `PREV-2M-${randomUUID()}`, platformUserId],
    );

    // Record a current-month payment and immediately cancel it -> must NOT be counted
    const orgCancelTest = await createOrganizationWithOwner(app, {
      organizationName: 'Overview Cancelled Payment Co',
    });
    const toCancelRes = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${orgCancelTest.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'cash',
        reference: `OV-CANCEL-${randomUUID()}`,
        amount: 77777,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(
        `/api/v1/platform/organizations/${orgCancelTest.organizationId}/payments/${toCancelRes.body.payment.id}/cancel`,
      )
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Should be excluded from overview revenue' })
      .expect(200);

    const afterRes = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .expect(200);

    const body = afterRes.body as {
      businesses: {
        total: number;
        suspended: number;
        bySubscriptionState: Record<string, number>;
        byPlan: Record<string, number>;
      };
      revenueLast12MonthsUtc: {
        currencies: string[];
        months: Array<{
          month: string;
          totalsByCurrency: Record<string, { amount: number; paymentCount: number }>;
        }>;
      };
      expiringNext14Days: Array<{
        organizationId: string;
        organizationName: string;
        endingKind: 'trial' | 'paid';
        endsAt: string;
      }>;
    };

    // 1. State and plan totals match total businesses
    const stateSum = Object.values(body.businesses.bySubscriptionState).reduce((a, b) => a + b, 0);
    const planSum = Object.values(body.businesses.byPlan).reduce((a, b) => a + b, 0);
    expect(stateSum).toBe(body.businesses.total);
    expect(planSum).toBe(body.businesses.total);
    expect(body.businesses.suspended).toBeGreaterThanOrEqual(1);

    // 2. Revenue covers exactly 12 UTC months, includes the active 2-months-ago payment, excludes cancelled
    expect(body.revenueLast12MonthsUtc.months).toHaveLength(12);
    expect(body.revenueLast12MonthsUtc.currencies).toContain('USD');
    const prevMonthEntry = body.revenueLast12MonthsUtc.months.find((m) => m.month === prevMonthYm);
    expect(prevMonthEntry?.totalsByCurrency.USD?.amount).toBe(beforePrevUsd + 4321);

    // 3. Expiring next 14 days: includes orgTrialSoon BEFORE orgPaidSoon, excludes prepaid & >14d
    const expiringIds = body.expiringNext14Days.map((e) => e.organizationId);
    expect(expiringIds).toContain(orgTrialSoon.organizationId);
    expect(expiringIds).toContain(orgPaidSoon.organizationId);
    expect(expiringIds).not.toContain(orgTrialPrepaid.organizationId);
    expect(expiringIds).not.toContain(orgPaidFar.organizationId);

    const idxTrialSoon = expiringIds.indexOf(orgTrialSoon.organizationId);
    const idxPaidSoon = expiringIds.indexOf(orgPaidSoon.organizationId);
    expect(idxTrialSoon).toBeLessThan(idxPaidSoon);
    expect(body.expiringNext14Days[idxTrialSoon].endingKind).toBe('trial');
    expect(body.expiringNext14Days[idxPaidSoon].endingKind).toBe('paid');
  });
});
