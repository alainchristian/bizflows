import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { SystemDataSourceService } from '../src/common/database/system-data-source.service.js';
import { PlatformDataSourceService } from '../src/platform/platform-data-source.service.js';
import { createOrganizationWithOwner } from './utils/tenant-fixtures.js';

function getMigrationTestDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

describe('Subscription Payment Cancellation (Part B e2e)', () => {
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

    const email = `cancel-owner-${randomUUID()}@platform.test`;
    const password = 'PlatformPassword123!';
    const hash = await bcrypt.hash(password, 10);
    const inserted: Array<{ id: string }> = await adminDb.query(
      `INSERT INTO platform_users (email, password_hash, full_name, role, is_active, token_version)
       VALUES ($1, $2, 'Cancel Test Owner', 'owner', true, 1)
       RETURNING id`,
      [email, hash],
    );
    platformUserId = inserted[0].id;

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email, password })
      .expect(200);
    platformAccessToken = loginRes.body.accessToken as string;

    // Ensure starter and business plans have USD prices configured
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/starter')
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ prices: [{ currency: 'USD', monthlyPrice: 1500 }] })
      .expect(200);
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/business')
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ prices: [{ currency: 'USD', monthlyPrice: 4000 }] })
      .expect(200);
  });

  afterAll(async () => {
    if (adminDb?.isInitialized) {
      await adminDb.destroy();
    }
    await app.close();
  });

  it('cancels the latest payment, restores previous subscription state, writes audit log, allows reusing reference, and enforces ordering/already-cancelled rules', async () => {
    const owner = await createOrganizationWithOwner(app, {
      organizationName: 'Acme Cancel Co',
    });

    // Expire the trial so the org starts in a clean expired state (plan=free, paid_until=null, free_chosen_at=null)
    await adminDb.query(
      `UPDATE subscriptions
       SET trial_ends_at = now() - interval '2 days', paid_until = NULL, free_chosen_at = NULL, plan_code = 'free'
       WHERE organization_id = $1`,
      [owner.organizationId],
    );

    const ref1 = `REF-1-${randomUUID()}`;
    const ref2 = `REF-2-${randomUUID()}`;

    // Payment 1: starter for 1 month
    const p1Res = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'bank_transfer',
        reference: ref1,
        amount: 1500,
      })
      .expect(201);
    const p1 = p1Res.body.payment as { id: string; periodEnd: string; amount: number; reference: string };

    // Payment 2: starter for 2 more months
    const p2Res = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 2,
        method: 'bank_transfer',
        reference: ref2,
        amount: 3000,
      })
      .expect(201);
    const p2 = p2Res.body.payment as { id: string; periodEnd: string; amount: number; reference: string };

    // Validation: empty reason rejected (400), >500 chars rejected (400)
    await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${p2.id}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: '   ' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${p2.id}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'x'.repeat(501) })
      .expect(400);

    // Cannot cancel older payment p1 while p2 is still active
    await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${p1.id}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Trying older payment' })
      .expect(409);

    // Cancel latest active payment p2 -> restores subscription exactly to p1's periodEnd
    const cancelP2 = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${p2.id}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Recorded under wrong business' })
      .expect(200);

    expect(cancelP2.body.payment).toMatchObject({
      id: p2.id,
      amount: 3000,
      reference: ref2,
      cancelledByPlatformUserId: platformUserId,
      cancellationReason: 'Recorded under wrong business',
    });
    expect(cancelP2.body.payment.cancelledAt).toBeTruthy();
    expect(cancelP2.body.organization.planCode).toBe('starter');
    expect(cancelP2.body.organization.paidUntil).toBe(p1.periodEnd);

    // Cannot cancel p2 a second time
    await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${p2.id}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Second cancel attempt' })
      .expect(409);

    // Audit log written
    const auditLogs: Array<{ action: string; metadata: Record<string, unknown> }> =
      await adminDb.query(
        `SELECT action, metadata FROM platform_audit_logs
         WHERE entity_id = $1 AND action = 'platform.subscription_payment_cancelled'
         ORDER BY created_at DESC LIMIT 1`,
        [owner.organizationId],
      );
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].metadata).toMatchObject({
      paymentId: p2.id,
      reference: ref2,
      reason: 'Recorded under wrong business',
      restoredPlanCode: 'starter',
      restoredPaidUntil: p1.periodEnd,
    });

    // Cancelled reference ref2 can now be recorded again for the same business
    const p2Redo = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'bank_transfer',
        reference: ref2,
        amount: 1500,
      })
      .expect(201);

    // Duplicate of active reference ref2 is still rejected by DB partial unique index (409)
    await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'bank_transfer',
        reference: ref2,
        amount: 1500,
      })
      .expect(409);

    // Cancel p2Redo, then p1 becomes latest active and can be cancelled -> restores back to free/expired
    await request(app.getHttpServer())
      .post(
        `/api/v1/platform/organizations/${owner.organizationId}/payments/${p2Redo.body.payment.id}/cancel`,
      )
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Undo redo' })
      .expect(200);

    const cancelP1 = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${p1.id}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Undo initial payment' })
      .expect(200);

    expect(cancelP1.body.organization.planCode).toBe('free');
    expect(cancelP1.body.organization.paidUntil).toBeNull();
    expect(cancelP1.body.organization.subscriptionState).toBe('expired');
  });

  it('refuses (409) cancelling a legacy payment with no recorded previous state and refuses when subscription changed after payment (e.g. chose Free)', async () => {
    const owner = await createOrganizationWithOwner(app, {
      organizationName: 'Legacy & Mismatch Co',
    });

    // 1. Legacy payment (previous_plan_code IS NULL)
    const legacyRef = `LEGACY-${randomUUID()}`;
    const [legacyRow]: Array<{ id: string; period_end: Date }> = await adminDb.query(
      `INSERT INTO subscription_payments
         (organization_id, plan_code, currency, amount, months, method, reference,
          period_start, period_end, recorded_by_platform_user_id)
       VALUES ($1, 'starter', 'USD', 1500, 1, 'cash', $2, now(), now() + interval '1 month', $3)
       RETURNING id, period_end`,
      [owner.organizationId, legacyRef, platformUserId],
    );
    await adminDb.query(
      `UPDATE subscriptions SET plan_code = 'starter', paid_until = $2, free_chosen_at = NULL WHERE organization_id = $1`,
      [owner.organizationId, legacyRow.period_end],
    );

    const legacyCancel = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${legacyRow.id}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Legacy test' })
      .expect(409);
    expect(legacyCancel.body.message).toMatch(/previous subscription state/i);

    // 2. Subscription changed after payment (e.g. paid period lapsed and business chose Free)
    const owner2 = await createOrganizationWithOwner(app, {
      organizationName: 'Chose Free After Lapse Co',
    });
    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner2.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'bank_transfer',
        reference: `LAPSE-${randomUUID()}`,
        amount: 1500,
      })
      .expect(201);
    const payId = payRes.body.payment.id as string;

    // Simulate business choosing Free after lapse
    await adminDb.query(
      `UPDATE subscriptions SET plan_code = 'free', free_chosen_at = now() WHERE organization_id = $1`,
      [owner2.organizationId],
    );

    const mismatchRes = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner2.organizationId}/payments/${payId}/cancel`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({ reason: 'Too late' })
      .expect(409);
    expect(mismatchRes.body.message).toMatch(/subscription has changed/i);
  });

  it('serializes simultaneous cancellations and cancel racing a new payment', async () => {
    // 1. Two simultaneous cancellations -> exactly one 200 and one 409
    const ownerA = await createOrganizationWithOwner(app, {
      organizationName: 'Race Cancel Co',
    });
    const pA = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${ownerA.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'cash',
        reference: `RACE-C-${randomUUID()}`,
        amount: 1500,
      })
      .expect(201);
    const pAId = pA.body.payment.id as string;

    const [c1, c2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${ownerA.organizationId}/payments/${pAId}/cancel`)
        .set('Authorization', `Bearer ${platformAccessToken}`)
        .send({ reason: 'Concurrent cancel 1' }),
      request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${ownerA.organizationId}/payments/${pAId}/cancel`)
        .set('Authorization', `Bearer ${platformAccessToken}`)
        .send({ reason: 'Concurrent cancel 2' }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([200, 409]);

    // 2. Cancel racing a new payment -> consistent final state
    const ownerB = await createOrganizationWithOwner(app, {
      organizationName: 'Race Cancel vs New Payment Co',
    });
    const pB1 = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${ownerB.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'cash',
        reference: `RACE-P1-${randomUUID()}`,
        amount: 1500,
      })
      .expect(201);
    const pB1Id = pB1.body.payment.id as string;

    const [cancelRes, newPayRes] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${ownerB.organizationId}/payments/${pB1Id}/cancel`)
        .set('Authorization', `Bearer ${platformAccessToken}`)
        .send({ reason: 'Racing cancel' }),
      request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${ownerB.organizationId}/payments`)
        .set('Authorization', `Bearer ${platformAccessToken}`)
        .send({
          planCode: 'starter',
          currency: 'USD',
          months: 1,
          method: 'cash',
          reference: `RACE-P2-${randomUUID()}`,
          amount: 1500,
        }),
    ]);

    expect(newPayRes.status).toBe(201);
    expect([200, 409]).toContain(cancelRes.status);

    // Final subscription paid_until must match the new payment's periodEnd in BOTH orderings
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/platform/organizations/${ownerB.organizationId}`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .expect(200);
    expect(detail.body.paidUntil).toBe(newPayRes.body.payment.periodEnd);
  });

  it('denies bizflow_app and bizflow_system all access to subscription_payments and enforces append-only trigger against DELETE and non-cancellation UPDATE', async () => {
    const appDb = app.get(DataSource);
    const systemDb = app.get(SystemDataSourceService);
    const platformDb = app.get(PlatformDataSourceService);

    await expect(appDb.query('SELECT id FROM subscription_payments LIMIT 1')).rejects.toThrow(
      /permission denied/i,
    );
    await expect(
      systemDb.transaction((q) => q('SELECT id FROM subscription_payments LIMIT 1')),
    ).rejects.toThrow(/permission denied/i);

    const owner = await createOrganizationWithOwner(app, {
      organizationName: 'Append Only Trigger Co',
    });
    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${owner.organizationId}/payments`)
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .send({
        planCode: 'starter',
        currency: 'USD',
        months: 1,
        method: 'other',
        reference: `APPEND-${randomUUID()}`,
        amount: 1500,
      })
      .expect(201);
    const payId = payRes.body.payment.id as string;

    // Platform role cannot DELETE or UPDATE non-cancellation columns
    await expect(
      platformDb.query('DELETE FROM subscription_payments WHERE id = $1', [payId]),
    ).rejects.toThrow(/permission denied|append-only/i);
    await expect(
      platformDb.query('UPDATE subscription_payments SET amount = 1 WHERE id = $1', [payId]),
    ).rejects.toThrow(/permission denied|append-only/i);

    // Even superuser cannot DELETE or rewrite amount/reference on subscription_payments (trigger)
    await expect(
      adminDb.query('DELETE FROM subscription_payments WHERE id = $1', [payId]),
    ).rejects.toThrow(/append-only/i);
    await expect(
      adminDb.query('UPDATE subscription_payments SET amount = 999 WHERE id = $1', [payId]),
    ).rejects.toThrow(/append-only/i);
  });

  it('R2: orders concurrent payment pairs by exact application order so both payments can always be cancelled (10 pairs)', async () => {
    const owner = await createOrganizationWithOwner(app, {
      organizationName: 'Concurrent Pairs Cancel Co',
    });

    for (let round = 0; round < 10; round += 1) {
      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/platform/organizations/${owner.organizationId}/payments`)
          .set('Authorization', `Bearer ${platformAccessToken}`)
          .send({
            planCode: 'starter',
            currency: 'USD',
            months: 1,
            method: 'bank_transfer',
            reference: `PAIR-${round}-A-${randomUUID().slice(0, 6)}`,
            amount: 1500,
          }),
        request(app.getHttpServer())
          .post(`/api/v1/platform/organizations/${owner.organizationId}/payments`)
          .set('Authorization', `Bearer ${platformAccessToken}`)
          .send({
            planCode: 'starter',
            currency: 'USD',
            months: 1,
            method: 'bank_transfer',
            reference: `PAIR-${round}-B-${randomUUID().slice(0, 6)}`,
            amount: 1500,
          }),
      ]);
      expect(resA.status).toBe(201);
      expect(resB.status).toBe(201);

      // Fetch organization detail to see payments ordered latest-first
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/platform/organizations/${owner.organizationId}`)
        .set('Authorization', `Bearer ${platformAccessToken}`)
        .expect(200);
      const active = (
        detail.body.subscriptionPayments as Array<{ id: string; cancelledAt: string | null }>
      ).filter((p) => p.cancelledAt === null);
      expect(active).toHaveLength(2);

      // Cancel the latest active payment first, then the earlier one: BOTH must succeed (200)
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${active[0].id}/cancel`)
        .set('Authorization', `Bearer ${platformAccessToken}`)
        .send({ reason: `Cancel latest in round ${round}` })
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${owner.organizationId}/payments/${active[1].id}/cancel`)
        .set('Authorization', `Bearer ${platformAccessToken}`)
        .send({ reason: `Cancel first in round ${round}` })
        .expect(200);
    }
  });
});
