import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { MetadataScanner, ModulesContainer } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { verifyUserEmailThroughApi } from './utils/tenant-fixtures.js';
import { OrganizationContextGuard } from './../src/common/guards/organization-context.guard.js';
import { ALLOW_WHEN_EXPIRED_KEY } from './../src/common/subscription-state.js';

const execFileAsync = promisify(execFile);

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

function getMigrationTestDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

const REQUEST_METHOD_NAMES: Record<number, string> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.DELETE]: 'DELETE',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.OPTIONS]: 'OPTIONS',
  [RequestMethod.HEAD]: 'HEAD',
  [RequestMethod.ALL]: 'ALL',
};

function discoverNonGetNonAllowedWhenExpiredRoutes(
  app: INestApplication,
): Array<{ method: string; path: string }> {
  const modulesContainer = app.get(ModulesContainer);
  const metadataScanner = app.get(MetadataScanner);
  const routes: Array<{ method: string; path: string }> = [];

  for (const moduleRef of modulesContainer.values()) {
    for (const controllerWrapper of moduleRef.controllers.values()) {
      const controllerClass = controllerWrapper.metatype;
      const instance = controllerWrapper.instance as Record<string, unknown> | undefined;
      if (!controllerClass || !instance) continue;

      const controllerPathRaw = Reflect.getMetadata(PATH_METADATA, controllerClass) as
        | string
        | string[]
        | undefined;
      const controllerPath = Array.isArray(controllerPathRaw)
        ? controllerPathRaw[0]
        : (controllerPathRaw ?? '');
      const controllerGuards =
        (Reflect.getMetadata(GUARDS_METADATA, controllerClass) as unknown[] | undefined) ?? [];

      const prototype = Object.getPrototypeOf(instance) as object;
      for (const methodName of metadataScanner.getAllMethodNames(prototype)) {
        const handler = (prototype as Record<string, unknown>)[methodName];
        if (typeof handler !== 'function') continue;

        const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (requestMethod === undefined) continue;

        const methodVerb = REQUEST_METHOD_NAMES[requestMethod];
        if (!methodVerb || methodVerb === 'GET' || methodVerb === 'HEAD' || methodVerb === 'OPTIONS') {
          continue;
        }

        const handlerGuards =
          (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? [];
        const allGuards = [...controllerGuards, ...handlerGuards];
        if (!allGuards.includes(OrganizationContextGuard)) continue;

        const allowWhenExpired = Boolean(
          Reflect.getMetadata(ALLOW_WHEN_EXPIRED_KEY, handler) ??
            Reflect.getMetadata(ALLOW_WHEN_EXPIRED_KEY, controllerClass),
        );
        if (allowWhenExpired) continue;

        const handlerPathRaw = Reflect.getMetadata(PATH_METADATA, handler) as
          | string
          | string[]
          | undefined;
        const handlerPath = Array.isArray(handlerPathRaw)
          ? handlerPathRaw[0]
          : (handlerPathRaw ?? '');

        const joined = ['/api/v1', controllerPath, handlerPath]
          .map((part) => part.replace(/^\/+|\/+$/g, ''))
          .filter(Boolean)
          .join('/');

        const concretePath = `/${joined.replace(/:[a-zA-Z0-9_]+/g, '00000000-0000-4000-8000-000000000001')}`;
        routes.push({ method: methodVerb, path: concretePath });
      }
    }
  }

  return routes;
}

describe('Plans, Trial & Subscriptions (e2e)', () => {
  let app: INestApplication<App>;
  let ownerDataSource: DataSource;
  let appDataSource: DataSource;
  let platformToken: string;
  const migrationDbUrl = getMigrationTestDatabaseUrl();

  beforeAll(async () => {
    ownerDataSource = new DataSource({
      type: 'postgres',
      url: migrationDbUrl,
    });
    await ownerDataSource.initialize();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    await app.listen(0);

    appDataSource = app.get(DataSource);

    const platformEmail = uniqueEmail('plat-sub-owner');
    const platformPassword = 'PlatformSubPassword!2026';
    const scriptPath = path.resolve(
      process.cwd(),
      'src/platform/scripts/create-platform-owner.ts',
    );
    const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
    await execFileAsync(
      process.execPath,
      [tsxCli, scriptPath, '--email', platformEmail, '--name', 'Sub Owner'],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: migrationDbUrl,
          PLATFORM_OWNER_PASSWORD: platformPassword,
        },
      },
    );

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: platformEmail, password: platformPassword })
      .expect(200);
    platformToken = loginRes.body.accessToken as string;
  });

  afterAll(async () => {
    // Restore default plan prices to NULL so subsequent tests see clean defaults
    await ownerDataSource.query(`DELETE FROM plan_prices WHERE currency <> 'USD'`);
    await ownerDataSource.query(`UPDATE plan_prices SET monthly_price = NULL`);
    await ownerDataSource.query(
      `UPDATE plans SET max_users = 1, max_invoices_per_month = 10 WHERE code = 'free'`,
    );
    await ownerDataSource.query(
      `UPDATE plans SET max_users = 3, max_invoices_per_month = NULL WHERE code = 'starter'`,
    );
    await ownerDataSource.query(
      `UPDATE plans SET max_users = 10, max_invoices_per_month = NULL WHERE code = 'business'`,
    );
    await app.close();
    await ownerDataSource.destroy();
  });

  async function registerUser(prefix: string) {
    const email = uniqueEmail(prefix);
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'UserSecretPassword!1', fullName: `${prefix} User` })
      .expect(201);
    await verifyUserEmailThroughApi(app, email);
    return { email, accessToken: res.body.accessToken as string, userId: res.body.user.id as string };
  }

  async function createOrg(accessToken: string, name: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name, countryCode: 'RW', baseCurrency: 'RWF' })
      .expect(201);
    return res.body.id as string;
  }

  describe('T1: Billing table privileges & tenant cannot tamper with subscriptions', () => {
    it('enforces exact privileges on plans, plan_prices, subscriptions, and subscription_payments and blocks tenant writes', async () => {
      const privs: Array<{ grantee: string; table_name: string; privilege_type: string }> =
        await ownerDataSource.query(
          `SELECT grantee, table_name, privilege_type
           FROM information_schema.role_table_grants
           WHERE table_schema = 'public'
             AND table_name IN ('plans', 'plan_prices', 'subscriptions', 'subscription_payments')
             AND grantee IN ('bizflow_app', 'bizflow_system', 'PUBLIC')
           ORDER BY grantee, table_name, privilege_type`,
        );

      expect(privs).toEqual([
        { grantee: 'bizflow_app', table_name: 'plan_prices', privilege_type: 'SELECT' },
        { grantee: 'bizflow_app', table_name: 'plans', privilege_type: 'SELECT' },
        { grantee: 'bizflow_app', table_name: 'subscriptions', privilege_type: 'SELECT' },
        { grantee: 'bizflow_system', table_name: 'plan_prices', privilege_type: 'SELECT' },
        { grantee: 'bizflow_system', table_name: 'plans', privilege_type: 'SELECT' },
        { grantee: 'bizflow_system', table_name: 'subscriptions', privilege_type: 'SELECT' },
      ]);

      await expect(
        appDataSource.query(`UPDATE plans SET name = 'Hacked' WHERE code = 'starter'`),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        appDataSource.query(
          `UPDATE plan_prices SET monthly_price = 0 WHERE plan_code = 'starter' AND currency = 'USD'`,
        ),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        appDataSource.query(`UPDATE subscriptions SET paid_until = now() + interval '10 years'`),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        appDataSource.query(`SELECT 1 FROM subscription_payments LIMIT 1`),
      ).rejects.toThrow(/permission denied/i);
    });
  });

  describe('T2: States, second-business rule, dynamic route discovery when expired, limits & concurrency', () => {
    it('grants 30-day trial only to first business, starts second business expired, blocks suspended owner from creating another, and enforces expired across all routes', async () => {
      const user = await registerUser('trial-owner');
      const org1 = await createOrg(user.accessToken, `FirstBiz-${randomUUID().slice(0, 6)}`);

      const billing1 = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', org1)
        .expect(200);
      expect(billing1.body.state).toBe('trialing');
      expect(billing1.body.limits.maxUsers).toBe(10); // Business limits during trial
      expect(billing1.body.limits.maxInvoicesPerMonth).toBeNull();

      // Cannot choose Free while trialing
      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/billing/choose-free')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', org1)
        .expect(409);

      // Second business by the same owner starts expired
      const org2 = await createOrg(user.accessToken, `SecondBiz-${randomUUID().slice(0, 6)}`);
      const billing2 = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', org2)
        .expect(200);
      expect(billing2.body.state).toBe('expired');

      // Dynamic route discovery: EVERY non-GET route behind OrganizationContextGuard (except choose-free) returns 403 SUBSCRIPTION_REQUIRED
      const guardedRoutes = discoverNonGetNonAllowedWhenExpiredRoutes(app);
      expect(guardedRoutes.length).toBeGreaterThanOrEqual(20);
      for (const route of guardedRoutes) {
        const methodLower = route.method.toLowerCase() as 'post' | 'patch' | 'put' | 'delete';
        const res = await request(app.getHttpServer())
          [methodLower](route.path)
          .set('Authorization', `Bearer ${user.accessToken}`)
          .set('X-Organization-Id', org2)
          .send({});
        expect({
          route: `${route.method} ${route.path}`,
          status: res.status,
          code: res.body?.code,
        }).toEqual({
          route: `${route.method} ${route.path}`,
          status: 403,
          code: 'SUBSCRIPTION_REQUIRED',
        });
      }

      // Suspend org1 -> user who owns a suspended business cannot create a third business
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org1}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: 'Testing suspended owner rule' })
        .expect(200);

      const thirdOrgRes = await request(app.getHttpServer())
        .post('/api/v1/organizations')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ name: 'Blocked Third Org', countryCode: 'RW', baseCurrency: 'RWF' })
        .expect(403);
      expect(thirdOrgRes.body.code).toBe('OWNER_HAS_SUSPENDED_ORGANIZATION');

      // Suspension wins over expired: suspending org2 prevents choosing Free
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org2}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: 'Testing suspension wins over Free' })
        .expect(200);
      const chooseFreeSuspended = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/billing/choose-free')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', org2)
        .expect(403);
      expect(chooseFreeSuspended.body.code).toBe('ORGANIZATION_SUSPENDED');

      // Reactivate org2 -> now Owner can choose Free!
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org2}/reactivate`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(200);

      const chosen = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/billing/choose-free')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', org2)
        .expect(200);
      expect(chosen.body.state).toBe('free');
      expect(chosen.body.limits).toEqual({ maxUsers: 1, maxInvoicesPerMonth: 10 });
    });

    it('enforces Free invoice limit (10/month including voided) under parallel creation, user limit, and 7-day grace boundary', async () => {
      const owner = await registerUser('limit-owner');
      const orgId = await createOrg(owner.accessToken, `LimitBiz-${randomUUID().slice(0, 6)}`);

      // Move org to expired then choose Free
      await ownerDataSource.query(
        `UPDATE subscriptions SET trial_ends_at = now() - interval '1 day' WHERE organization_id = $1`,
        [orgId],
      );
      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/billing/choose-free')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(200);

      // Free user limit = 1 (owner already uses 1) -> inviting 2nd user fails with PLAN_LIMIT_REACHED
      const invRes = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ email: uniqueEmail('blocked-invite'), role: 'member' })
        .expect(403);
      expect(invRes.body).toMatchObject({
        code: 'PLAN_LIMIT_REACHED',
        resource: 'users',
        limit: 1,
        current: 1,
      });

      // Set up customer & catalog item for invoice limit test
      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ fullName: 'Limit Customer', email: uniqueEmail('lc') })
        .expect(201);
      const customer = await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(201);
      const item = await request(app.getHttpServer())
        .post('/api/v1/sales/catalog-items')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ name: 'Service', type: 'service', priceAmount: 500000, currencyCode: 'RWF' })
        .expect(201);

      const createInv = () =>
        request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Organization-Id', orgId)
          .send({
            customerId: customer.body.id,
            currencyCode: 'RWF',
            dueDate: '2027-01-15',
            items: [{ catalogItemId: item.body.id, quantity: 1 }],
          });

      // Create 9 invoices; void one of them to verify voided invoices still count
      const firstInv = await createInv().expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${firstInv.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${firstInv.body.id}/void`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(201);

      for (let i = 0; i < 8; i += 1) {
        await createInv().expect(201);
      }

      // Now at 9/10: send 5 parallel creations -> exactly ONE 201 and FOUR 403 PLAN_LIMIT_REACHED
      const parallelRes = await Promise.all(Array.from({ length: 5 }, () => createInv()));
      const statuses = parallelRes.map((r) => r.status).sort((a, b) => a - b);
      expect(statuses).toEqual([201, 403, 403, 403, 403]);
      for (const failed of parallelRes.filter((r) => r.status === 403)) {
        expect(failed.body).toMatchObject({
          code: 'PLAN_LIMIT_REACHED',
          resource: 'invoices',
          limit: 10,
          current: 10,
        });
      }

      // Grace period boundary: 6 days past paid_until -> still active (inGracePeriod = true)
      await ownerDataSource.query(
        `UPDATE subscriptions
         SET plan_code = 'starter', paid_until = now() - interval '6 days', free_chosen_at = NULL
         WHERE organization_id = $1`,
        [orgId],
      );
      const graceBilling = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(200);
      expect(graceBilling.body.state).toBe('active');
      expect(graceBilling.body.inGracePeriod).toBe(true);
      await createInv().expect(201); // Starter has unlimited invoices

      // 8 days past paid_until -> expired
      await ownerDataSource.query(
        `UPDATE subscriptions
         SET paid_until = now() - interval '8 days'
         WHERE organization_id = $1`,
        [orgId],
      );
      const expiredInv = await createInv().expect(403);
      expect(expiredInv.body.code).toBe('SUBSCRIPTION_REQUIRED');
    });
  });

  describe('T3: Platform plans management, subscription payments, amount mismatch flag & parallel duplicate refusal', () => {
    it('enforces tenant 401, updates plans with audit, records payments atomically, flags mismatches, and refuses parallel duplicate references', async () => {
      const tenant = await registerUser('billing-tenant');
      const orgId = await createOrg(tenant.accessToken, `PaidBiz-${randomUUID().slice(0, 6)}`);

      // Tenant tokens get 401 on all T3 platform routes
      await request(app.getHttpServer())
        .get('/api/v1/platform/plans')
        .set('Authorization', `Bearer ${tenant.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .patch('/api/v1/platform/plans/starter')
        .set('Authorization', `Bearer ${tenant.accessToken}`)
        .send({ prices: [{ currency: 'USD', monthlyPrice: 1500 }] })
        .expect(401);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgId}/payments`)
        .set('Authorization', `Bearer ${tenant.accessToken}`)
        .send({
          planCode: 'starter',
          currency: 'USD',
          months: 1,
          method: 'cash',
          reference: 'TENANT-TRY',
          amount: 1500,
        })
        .expect(401);

      // Recording payment before price is set -> 409
      await ownerDataSource.query(
        `DELETE FROM plan_prices WHERE plan_code = 'starter' AND currency <> 'USD'`,
      );
      await ownerDataSource.query(
        `UPDATE plan_prices SET monthly_price = NULL WHERE plan_code = 'starter' AND currency = 'USD'`,
      );
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgId}/payments`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          planCode: 'starter',
          currency: 'RWF',
          months: 1,
          method: 'mobile_money',
          reference: 'NO-PRICE-YET',
          amount: 1000000,
        })
        .expect(409);

      // Update starter prices (10,000 RWF = 1000000 minor; $15.00 = 1500 minor); cannot change code
      await request(app.getHttpServer())
        .patch('/api/v1/platform/plans/starter')
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ code: 'hacked', prices: [{ currency: 'USD', monthlyPrice: 1500 }] })
        .expect(400);

      const updatedPlan = await request(app.getHttpServer())
        .patch('/api/v1/platform/plans/starter')
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          prices: [
            { currency: 'USD', monthlyPrice: 1500 },
            { currency: 'RWF', monthlyPrice: 1000000 },
          ],
        })
        .expect(200);
      expect(updatedPlan.body).toMatchObject({
        code: 'starter',
        prices: [
          { currency: 'USD', monthlyPrice: 1500 },
          { currency: 'RWF', monthlyPrice: 1000000 },
        ],
      });

      // Parallel duplicate payment with mismatched amount (discount): exactly ONE 201 and FIVE 409s
      const dupRef = `MOMO-${randomUUID().slice(0, 8)}`;
      const parallelPayments = await Promise.all(
        Array.from({ length: 6 }, () =>
          request(app.getHttpServer())
            .post(`/api/v1/platform/organizations/${orgId}/payments`)
            .set('Authorization', `Bearer ${platformToken}`)
            .send({
              planCode: 'starter',
              currency: 'RWF',
              months: 2,
              method: 'mobile_money',
              reference: dupRef,
              amount: 1800000, // expected 2_000_000 -> amountMismatch: true
            }),
        ),
      );
      const payStatuses = parallelPayments.map((r) => r.status).sort((a, b) => a - b);
      expect(payStatuses).toEqual([201, 409, 409, 409, 409, 409]);

      const winner = parallelPayments.find((r) => r.status === 201)!;
      // Paid during trial: stays trialing with Business limits until trial_ends_at
      expect(winner.body.organization.subscriptionState).toBe('trialing');
      expect(winner.body.organization.paidUntil).toEqual(expect.any(String));
      expect(winner.body.organization.subscriptionPayments).toHaveLength(1);

      // Verify audit log recorded amountMismatch = true
      const auditRows: Array<{ metadata: { amountMismatch?: boolean; expectedAmount?: number } }> =
        await ownerDataSource.query(
          `SELECT metadata FROM platform_audit_logs
           WHERE entity_id = $1 AND action = 'platform.subscription_payment_recorded'`,
          [orgId],
        );
      expect(auditRows).toHaveLength(1);
      expect(auditRows[0].metadata).toMatchObject({
        amountMismatch: true,
        expectedAmount: 2000000,
      });

      // Append-only trigger rejects UPDATE / DELETE on subscription_payments
      const paymentId = winner.body.payment.id as string;
      await expect(
        ownerDataSource.query(`UPDATE subscription_payments SET amount = 1 WHERE id = $1`, [
          paymentId,
        ]),
      ).rejects.toThrow(/append-only/i);
      await expect(
        ownerDataSource.query(`DELETE FROM subscription_payments WHERE id = $1`, [paymentId]),
      ).rejects.toThrow(/append-only/i);
    });
  });

  describe('Rework 1 (R1, R3, R4, R5, R6)', () => {
    it('R1: prevents a demoted former owner and a co-owner from getting a second free trial, and locks down user_owner_history', async () => {
      const historyPrivs: Array<{ grantee: string; privilege_type: string }> =
        await ownerDataSource.query(
          `SELECT grantee, privilege_type
           FROM information_schema.role_table_grants
           WHERE table_schema = 'public'
             AND table_name = 'user_owner_history'
             AND grantee IN ('PUBLIC', 'bizflow_app', 'bizflow_system', 'bizflow_platform')`,
        );
      expect(historyPrivs).toEqual([]);

      // User A creates Farm 1 -> trialing
      const userA = await registerUser('farm-a');
      const userB = await registerUser('farm-b');
      const farm1 = await createOrg(userA.accessToken, `Farm1-${randomUUID().slice(0, 6)}`);

      // A invites B as owner, B accepts
      const inv = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${userA.accessToken}`)
        .set('X-Organization-Id', farm1)
        .send({ email: userB.email, role: 'owner' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${inv.body.id}/accept`)
        .set('Authorization', `Bearer ${userB.accessToken}`)
        .expect(201);

      // B demotes A to member
      const membersRes = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/members')
        .set('Authorization', `Bearer ${userB.accessToken}`)
        .set('X-Organization-Id', farm1)
        .expect(200);
      const memberA = (
        membersRes.body as Array<{ membershipId: string; userId: string }>
      ).find((m) => m.userId === userA.userId)!;

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${memberA.membershipId}/role`)
        .set('Authorization', `Bearer ${userB.accessToken}`)
        .set('X-Organization-Id', farm1)
        .send({ role: 'member' })
        .expect(200);

      // A creates Farm 2 -> MUST start expired (not trialing!)
      const farm2 = await createOrg(userA.accessToken, `Farm2-${randomUUID().slice(0, 6)}`);
      const farm2Billing = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${userA.accessToken}`)
        .set('X-Organization-Id', farm2)
        .expect(200);
      expect(farm2Billing.body.state).toBe('expired');

      // Co-owner B (who never created a business) creates Farm 3 -> also starts expired
      const farm3 = await createOrg(userB.accessToken, `Farm3-${randomUUID().slice(0, 6)}`);
      const farm3Billing = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${userB.accessToken}`)
        .set('X-Organization-Id', farm3)
        .expect(200);
      expect(farm3Billing.body.state).toBe('expired');
    });

    it('R3: excludes expired pending invitations from Plan & billing user count', async () => {
      const owner = await registerUser('exp-inv-owner');
      const orgId = await createOrg(owner.accessToken, `ExpInvBiz-${randomUUID().slice(0, 6)}`);

      // Insert 2 already-expired pending invitations
      for (let i = 0; i < 2; i += 1) {
        const created = await request(app.getHttpServer())
          .post('/api/v1/organizations/current/invitations')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Organization-Id', orgId)
          .send({ email: uniqueEmail(`old-inv-${i}`), role: 'member' })
          .expect(201);
        await ownerDataSource.query(
          `UPDATE invitations SET expires_at = now() - interval '1 day' WHERE id = $1`,
          [created.body.id],
        );
      }

      const billing = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(200);
      expect(billing.body.usage.members).toBe(1);
      expect(billing.body.usage.pendingInvitations).toBe(0);
      expect(billing.body.usage.users).toBe(1);
    });

    it('R4: rejects PATCH /platform/plans/:code with { name: null } with 400 (never 500)', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/platform/plans/starter')
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ name: null })
        .expect(400);
    });

    it('R5 & R6: tests invitation acceptance when expired and at user limit, quotation conversion at invoice limit, and non-owner choose-free', async () => {
      const owner = await registerUser('r6-owner');
      const admin = await registerUser('r6-admin');
      const invitee = await registerUser('r6-invitee');
      const orgId = await createOrg(owner.accessToken, `R6Biz-${randomUUID().slice(0, 6)}`);

      // Add admin while trialing
      const adminInv = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ email: admin.email, role: 'admin' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${adminInv.body.id}/accept`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(201);

      // Send pending invitation to invitee while still trialing
      const pendingInv = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ email: invitee.email, role: 'member' })
        .expect(201);

      // Expire the org
      await ownerDataSource.query(
        `UPDATE subscriptions SET trial_ends_at = now() - interval '1 day' WHERE organization_id = $1`,
        [orgId],
      );

      // R6: Invitation acceptance while expired -> 403 SUBSCRIPTION_REQUIRED
      const expAccept = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${pendingInv.body.id}/accept`)
        .set('Authorization', `Bearer ${invitee.accessToken}`)
        .expect(403);
      expect(expAccept.body.code).toBe('SUBSCRIPTION_REQUIRED');

      // R6: Non-owner (admin) cannot choose Free -> 403
      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/billing/choose-free')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(403);

      // Owner chooses Free (limit = 1 user, 10 invoices/mo; org currently has 2 members)
      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/billing/choose-free')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(200);

      // R5 & R6: Accepting pending invitation at/over user limit -> 403 PLAN_LIMIT_REACHED with owner-ask message (not Plan & billing)
      const limitAccept = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${pendingInv.body.id}/accept`)
        .set('Authorization', `Bearer ${invitee.accessToken}`)
        .expect(403);
      expect(limitAccept.body).toMatchObject({
        code: 'PLAN_LIMIT_REACHED',
        resource: 'users',
        limit: 1,
        current: 2,
      });
      expect(limitAccept.body.message).toMatch(/ask its owner/i);
      expect(limitAccept.body.message).not.toMatch(/plan & billing/i);

      // R6: Quotation conversion at the Free monthly invoice limit (10) -> 403 PLAN_LIMIT_REACHED
      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ fullName: 'Quotation Customer', email: uniqueEmail('qc') })
        .expect(201);
      const customer = await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(201);
      const item = await request(app.getHttpServer())
        .post('/api/v1/sales/catalog-items')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ name: 'Consulting', type: 'service', priceAmount: 100000, currencyCode: 'RWF' })
        .expect(201);

      // Create & accept a quotation
      const quotation = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({
          customerId: customer.body.id,
          currencyCode: 'RWF',
          items: [{ catalogItemId: item.body.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${quotation.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${quotation.body.id}/accept`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(201);

      // Fill up all 10 Free monthly invoices
      for (let i = 0; i < 10; i += 1) {
        await request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Organization-Id', orgId)
          .send({
            customerId: customer.body.id,
            currencyCode: 'RWF',
            dueDate: '2027-01-15',
            items: [{ catalogItemId: item.body.id, quantity: 1 }],
          })
          .expect(201);
      }

      // Converting the accepted quotation now hits the 10-invoice limit
      const convertRes = await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/from-quotation/${quotation.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({})
        .expect(403);
      expect(convertRes.body).toMatchObject({
        code: 'PLAN_LIMIT_REACHED',
        resource: 'invoices',
        limit: 10,
        current: 10,
      });
    });
  });

  describe('INSTRUCTION-006: Plan changes at renewal & payment during trial', () => {
    beforeAll(async () => {
      await ownerDataSource.query(
        `INSERT INTO plan_prices (plan_code, currency, monthly_price)
         VALUES
           ('starter', 'USD', 1500),
           ('starter', 'RWF', 1000000),
           ('business', 'USD', 3500),
           ('business', 'RWF', 2500000)
         ON CONFLICT (plan_code, currency)
         DO UPDATE SET monthly_price = EXCLUDED.monthly_price`,
      );
    });

    it('extends same plan, refuses different plan while paid_until is future (409), and allows different plan in grace & after expiry', async () => {
      const user = await registerUser('renewal-owner');
      const org1 = await createOrg(user.accessToken, `Ren1-${randomUUID().slice(0, 6)}`);
      // Second business has no trial -> starts expired, period starts now
      const org2 = await createOrg(user.accessToken, `Ren2-${randomUUID().slice(0, 6)}`);
      expect(org1).toBeTruthy();

      const beforeNowMs = Date.now();
      const firstPay = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org2}/payments`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          planCode: 'starter',
          currency: 'RWF',
          months: 1,
          method: 'mobile_money',
          reference: `REN-FIRST-${randomUUID().slice(0, 6)}`,
          amount: 1000000,
        })
        .expect(201);

      expect(firstPay.body.organization.subscriptionState).toBe('active');
      expect(firstPay.body.organization.planCode).toBe('starter');
      expect(
        Math.abs(new Date(firstPay.body.payment.periodStart as string).getTime() - beforeNowMs),
      ).toBeLessThan(60_000);
      const paidUntil1 = firstPay.body.organization.paidUntil as string;

      // Same plan during paid period: extends paid_until
      const extendPay = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org2}/payments`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          planCode: 'starter',
          currency: 'RWF',
          months: 1,
          method: 'mobile_money',
          reference: `REN-EXT-${randomUUID().slice(0, 6)}`,
          amount: 1000000,
        })
        .expect(201);
      const paidUntil2 = extendPay.body.organization.paidUntil as string;
      expect(new Date(paidUntil2).getTime()).toBeGreaterThan(new Date(paidUntil1).getTime());

      // Different plan while paid_until is in the future -> 409 PLAN_CHANGE_NOT_ALLOWED, nothing written
      const changeRefused = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org2}/payments`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          planCode: 'business',
          currency: 'RWF',
          months: 1,
          method: 'bank_transfer',
          reference: `REN-BLOCKED-${randomUUID().slice(0, 6)}`,
          amount: 2500000,
        })
        .expect(409);
      expect(changeRefused.body).toMatchObject({
        code: 'PLAN_CHANGE_NOT_ALLOWED',
        currentPlan: 'starter',
        paidUntil: paidUntil2,
      });

      const detailAfterRefusal = await request(app.getHttpServer())
        .get(`/api/v1/platform/organizations/${org2}`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(200);
      expect(detailAfterRefusal.body.subscriptionPayments).toHaveLength(2);
      expect(detailAfterRefusal.body.paidUntil).toBe(paidUntil2);

      // Different plan in 7-day grace period (paid_until 2 days ago) -> accepted!
      await ownerDataSource.query(
        `UPDATE subscriptions SET paid_until = now() - interval '2 days' WHERE organization_id = $1`,
        [org2],
      );
      const graceChange = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org2}/payments`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          planCode: 'business',
          currency: 'RWF',
          months: 1,
          method: 'bank_transfer',
          reference: `REN-GRACE-${randomUUID().slice(0, 6)}`,
          amount: 2500000,
        })
        .expect(201);
      expect(graceChange.body.organization.planCode).toBe('business');
      expect(graceChange.body.organization.subscriptionState).toBe('active');

      // Different plan after expiry (paid_until 10 days ago) -> accepted!
      await ownerDataSource.query(
        `UPDATE subscriptions SET paid_until = now() - interval '10 days' WHERE organization_id = $1`,
        [org2],
      );
      const expiredChange = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org2}/payments`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          planCode: 'starter',
          currency: 'RWF',
          months: 1,
          method: 'cash',
          reference: `REN-EXP-${randomUUID().slice(0, 6)}`,
          amount: 1000000,
        })
        .expect(201);
      expect(expiredChange.body.organization.planCode).toBe('starter');
    });

    it('serializes parallel payments for two different plans on an unpaid business (only one plan accepted)', async () => {
      const user = await registerUser('race-plan-owner');
      const org1 = await createOrg(user.accessToken, `RaceP1-${randomUUID().slice(0, 6)}`);
      const org2 = await createOrg(user.accessToken, `RaceP2-${randomUUID().slice(0, 6)}`);
      expect(org1).toBeTruthy();

      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/platform/organizations/${org2}/payments`)
          .set('Authorization', `Bearer ${platformToken}`)
          .send({
            planCode: 'starter',
            currency: 'RWF',
            months: 1,
            method: 'mobile_money',
            reference: `RACE-A-${randomUUID().slice(0, 6)}`,
            amount: 1000000,
          }),
        request(app.getHttpServer())
          .post(`/api/v1/platform/organizations/${org2}/payments`)
          .set('Authorization', `Bearer ${platformToken}`)
          .send({
            planCode: 'business',
            currency: 'RWF',
            months: 1,
            method: 'bank_transfer',
            reference: `RACE-B-${randomUUID().slice(0, 6)}`,
            amount: 2500000,
          }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);
      const loser = resA.status === 409 ? resA : resB;
      expect(loser.body.code).toBe('PLAN_CHANGE_NOT_ALLOWED');
    });

    it('keeps trial state and Business limits when paid during trial, starts paid period at trial_ends_at, and applies paid plan after trial ends', async () => {
      const user = await registerUser('prepaid-trial-owner');
      const orgId = await createOrg(user.accessToken, `PrepaidTrial-${randomUUID().slice(0, 6)}`);

      const beforePay = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(200);
      expect(beforePay.body.state).toBe('trialing');
      const trialEndsAt = beforePay.body.trialEndsAt as string;

      // Record 2 months of Starter during the trial
      const payRes = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgId}/payments`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          planCode: 'starter',
          currency: 'RWF',
          months: 2,
          method: 'mobile_money',
          reference: `TRIAL-PAY-${randomUUID().slice(0, 6)}`,
          amount: 2000000,
        })
        .expect(201);

      // Period starts at trial_ends_at (not now)
      expect(
        Math.abs(
          new Date(payRes.body.payment.periodStart as string).getTime() -
            new Date(trialEndsAt).getTime(),
        ),
      ).toBeLessThan(2000);
      expect(payRes.body.organization.subscriptionState).toBe('trialing');
      expect(payRes.body.organization.trialEndsAt).toBe(trialEndsAt);
      expect(payRes.body.organization.paidUntil).toBe(payRes.body.payment.periodEnd);

      // Tenant billing still shows trialing + Business limits (10 users) + upcoming Starter plan
      const duringTrial = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(200);
      expect(duringTrial.body).toMatchObject({
        state: 'trialing',
        planCode: 'business',
        limits: { maxUsers: 10, maxInvoicesPerMonth: null },
        upcomingPlanCode: 'starter',
        upcomingPlanName: 'Starter',
        upcomingPlanStartsAt: trialEndsAt,
      });

      // After trial ends, state becomes active and Starter limits (3 users) apply
      await ownerDataSource.query(
        `UPDATE subscriptions SET trial_ends_at = now() - interval '1 minute' WHERE organization_id = $1`,
        [orgId],
      );
      const afterTrial = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/billing')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', orgId)
        .expect(200);
      expect(afterTrial.body).toMatchObject({
        state: 'active',
        planCode: 'starter',
        limits: { maxUsers: 3, maxInvoicesPerMonth: null },
        upcomingPlanCode: null,
      });
    });
  });
});
