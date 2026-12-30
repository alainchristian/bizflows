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
import { inviteAndAcceptMember, verifyUserEmailThroughApi } from './utils/tenant-fixtures.js';
import { MembershipRole } from '../src/common/memberships/membership-role.enum.js';
import { OrganizationContextGuard } from './../src/common/guards/organization-context.guard.js';
import { OverdueInvoicesService } from './../src/invoicing/jobs/overdue-invoices.service.js';
import { PlatformDataSourceService } from './../src/platform/platform-data-source.service.js';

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

function discoverNonGetOrgGuardedRoutes(app: INestApplication): Array<{ method: string; path: string }> {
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

        // Replace route params like :id, :invoiceId, :quotationId with a valid UUID
        const concretePath = `/${joined.replace(/:[a-zA-Z0-9_]+/g, '00000000-0000-4000-8000-000000000001')}`;
        routes.push({ method: methodVerb, path: concretePath });
      }
    }
  }

  return routes;
}

describe('Platform Tenant Directory & Suspension (e2e)', () => {
  let app: INestApplication<App>;
  let ownerDataSource: DataSource;
  let appDataSource: DataSource;
  let platformDataSource: PlatformDataSourceService;
  let overdueService: OverdueInvoicesService;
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
    platformDataSource = app.get(PlatformDataSourceService);
    overdueService = app.get(OverdueInvoicesService);

    // Create a platform owner via CLI and sign in
    const platformEmail = uniqueEmail('plat-dir-owner');
    const platformPassword = 'PlatformDirPassword!2026';
    const scriptPath = path.resolve(
      process.cwd(),
      'src/platform/scripts/create-platform-owner.ts',
    );
    const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
    await execFileAsync(
      process.execPath,
      [tsxCli, scriptPath, '--email', platformEmail, '--name', 'Directory Owner'],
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
    await app.close();
    await ownerDataSource.destroy();
  });

  async function registerAndCreateOrg(orgName: string) {
    const email = uniqueEmail('tenant');
    const password = 'TenantSecretPassword!1';
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password, fullName: `${orgName} Owner` })
      .expect(201);
    await verifyUserEmailThroughApi(app, email);
    const accessToken = reg.body.accessToken as string;
    const refreshToken = reg.body.refreshToken as string;

    const org = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: orgName, countryCode: 'US', baseCurrency: 'USD' })
      .expect(201);

    return {
      email,
      password,
      accessToken,
      refreshToken,
      organizationId: org.body.id as string,
      organizationName: orgName,
    };
  }

  describe('T1: Complete privilege audit across ALL tables and columns', () => {
    it('asserts the exact complete privilege list for bizflow_platform across all tables/columns and exact rights on organization_status', async () => {
      const roleFlags: Array<{ rolsuper: boolean; rolbypassrls: boolean }> =
        await ownerDataSource.query(
          `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'bizflow_platform'`,
        );
      expect(roleFlags).toEqual([{ rolsuper: false, rolbypassrls: false }]);

      // Complete table-level grants for bizflow_platform across ALL public tables
      const tableGrants: Array<{ table_name: string; privilege_type: string }> =
        await ownerDataSource.query(
          `SELECT table_name, privilege_type
           FROM information_schema.role_table_grants
           WHERE table_schema = 'public' AND grantee = 'bizflow_platform'
           ORDER BY table_name, privilege_type`,
        );
      expect(tableGrants).toEqual([
        { table_name: 'organization_status', privilege_type: 'INSERT' },
        { table_name: 'organization_status', privilege_type: 'SELECT' },
        { table_name: 'organization_status', privilege_type: 'UPDATE' },
        { table_name: 'plan_prices', privilege_type: 'DELETE' },
        { table_name: 'plan_prices', privilege_type: 'INSERT' },
        { table_name: 'plan_prices', privilege_type: 'SELECT' },
        { table_name: 'plan_prices', privilege_type: 'UPDATE' },
        { table_name: 'plans', privilege_type: 'SELECT' },
        { table_name: 'platform_audit_logs', privilege_type: 'INSERT' },
        { table_name: 'platform_audit_logs', privilege_type: 'SELECT' },
        { table_name: 'platform_users', privilege_type: 'SELECT' },
        { table_name: 'subscription_payments', privilege_type: 'INSERT' },
        { table_name: 'subscription_payments', privilege_type: 'SELECT' },
        { table_name: 'subscriptions', privilege_type: 'SELECT' },
      ]);

      // Complete column-level grants for bizflow_platform across ALL public tables
      const colGrants: Array<{ table_name: string; column_name: string; privilege_type: string }> =
        await ownerDataSource.query(
          `SELECT table_name, column_name, privilege_type
           FROM information_schema.column_privileges
           WHERE table_schema = 'public' AND grantee = 'bizflow_platform'
           ORDER BY table_name, privilege_type, column_name`,
        );

      const byTableAndPriv = new Map<string, string[]>();
      for (const row of colGrants) {
        const key = `${row.table_name}:${row.privilege_type}`;
        const list = byTableAndPriv.get(key) ?? [];
        list.push(row.column_name);
        byTableAndPriv.set(key, list);
      }

      // Every table/privilege combination bizflow_platform holds at column level
      expect([...byTableAndPriv.keys()].sort()).toEqual([
        'memberships:SELECT',
        'organization_status:INSERT',
        'organization_status:SELECT',
        'organization_status:UPDATE',
        'organizations:SELECT',
        'plan_prices:INSERT',
        'plan_prices:SELECT',
        'plan_prices:UPDATE',
        'plans:SELECT',
        'plans:UPDATE',
        'platform_audit_logs:INSERT',
        'platform_audit_logs:SELECT',
        'platform_users:SELECT',
        'platform_users:UPDATE',
        'subscription_payments:INSERT',
        'subscription_payments:SELECT',
        'subscription_payments:UPDATE',
        'subscriptions:SELECT',
        'subscriptions:UPDATE',
        'users:SELECT',
      ]);

      expect(byTableAndPriv.get('plans:UPDATE')).toEqual([
        'max_invoices_per_month',
        'max_users',
        'name',
        'updated_at',
      ]);
      expect(byTableAndPriv.get('subscriptions:UPDATE')).toEqual([
        'free_chosen_at',
        'paid_until',
        'plan_code',
        'updated_at',
      ]);
      expect(byTableAndPriv.get('subscription_payments:UPDATE')).toEqual([
        'cancellation_reason',
        'cancelled_at',
        'cancelled_by_platform_user_id',
      ]);

      expect(byTableAndPriv.get('organizations:SELECT')).toEqual([
        'base_currency',
        'country_code',
        'created_at',
        'id',
        'industry',
        'name',
        'timezone',
      ]);
      expect(byTableAndPriv.get('memberships:SELECT')).toEqual([
        'created_at',
        'organization_id',
        'role',
        'user_id',
      ]);
      expect(byTableAndPriv.get('users:SELECT')).toEqual(['email', 'full_name', 'id']);
      expect(byTableAndPriv.get('platform_users:UPDATE')).toEqual(['last_login_at']);

      // Exact privileges on organization_status for bizflow_app, bizflow_system, and PUBLIC
      const statusTablePrivs: Array<{ grantee: string; privilege_type: string }> =
        await ownerDataSource.query(
          `SELECT grantee, privilege_type
           FROM information_schema.role_table_grants
           WHERE table_schema = 'public'
             AND table_name = 'organization_status'
             AND grantee IN ('bizflow_app', 'bizflow_system', 'PUBLIC')`,
        );
      expect(statusTablePrivs).toEqual([]);

      const statusColPrivs: Array<{ grantee: string; column_name: string; privilege_type: string }> =
        await ownerDataSource.query(
          `SELECT grantee, column_name, privilege_type
           FROM information_schema.column_privileges
           WHERE table_schema = 'public'
             AND table_name = 'organization_status'
             AND grantee IN ('bizflow_app', 'bizflow_system', 'PUBLIC')
           ORDER BY grantee, privilege_type, column_name`,
        );
      expect(statusColPrivs).toEqual([
        { grantee: 'bizflow_app', column_name: 'organization_id', privilege_type: 'SELECT' },
        { grantee: 'bizflow_app', column_name: 'status', privilege_type: 'SELECT' },
        { grantee: 'bizflow_system', column_name: 'organization_id', privilege_type: 'SELECT' },
        { grantee: 'bizflow_system', column_name: 'status', privilege_type: 'SELECT' },
      ]);
    });

    it('denies bizflow_platform reading password_hash or financial tables, and denies bizflow_app writing organization_status', async () => {
      await expect(
        platformDataSource.query('SELECT password_hash FROM users LIMIT 1'),
      ).rejects.toThrow(/permission denied/i);

      for (const table of ['invoices', 'customers', 'payments']) {
        await expect(
          platformDataSource.query(`SELECT 1 FROM "${table}" LIMIT 1`),
        ).rejects.toThrow(/permission denied/i);
      }

      const dummyOrgId = randomUUID();
      await expect(
        appDataSource.query(
          `INSERT INTO organization_status (organization_id, status) VALUES ($1, 'suspended')`,
          [dummyOrgId],
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        appDataSource.query(
          `UPDATE organization_status SET status = 'active' WHERE organization_id = $1`,
          [dummyOrgId],
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        appDataSource.query(`DELETE FROM organization_status WHERE organization_id = $1`, [
          dummyOrgId,
        ]),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        appDataSource.query(`SELECT reason FROM organization_status LIMIT 1`),
      ).rejects.toThrow(/permission denied/i);
    });
  });

  describe('T2 & T3: Directory, suspend/reactivate, dynamic route enforcement, invitations, downloads, overdue job', () => {
    it('lists, filters, inspects, suspends, enforces across ALL discovered org-guarded routes, skips overdue job, and reactivates', async () => {
      const uniquePrefix = `DirBiz-${randomUUID().slice(0, 8)}`;
      const orgA = await registerAndCreateOrg(`${uniquePrefix}-Alpha`);
      const orgB = await registerAndCreateOrg(`${uniquePrefix}-Beta`);

      // Prepare Org A & Org B data before suspension:
      // 1. Pending invitation for Org A
      const inviteeEmail = uniqueEmail('invitee');
      const inviteeReg = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: inviteeEmail, password: 'InviteePassword!1', fullName: 'Invitee User' })
        .expect(201);
      await verifyUserEmailThroughApi(app, inviteeEmail);
      const inviteeToken = inviteeReg.body.accessToken as string;

      const invRes = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('X-Organization-Id', orgA.organizationId)
        .send({ email: inviteeEmail, role: 'member' })
        .expect(201);
      const invitationId = invRes.body.id as string;

      // 2. Customer (via lead -> convert) + sent past-due invoice with PDF in both Org A and Org B
      const createPastDueSentInvoice = async (org: typeof orgA) => {
        const lead = await request(app.getHttpServer())
          .post('/api/v1/crm/leads')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .set('X-Organization-Id', org.organizationId)
          .send({ fullName: `${org.organizationName} Customer`, email: uniqueEmail('cust') })
          .expect(201);

        const cust = await request(app.getHttpServer())
          .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .set('X-Organization-Id', org.organizationId)
          .expect(201);

        const catalogItem = await request(app.getHttpServer())
          .post('/api/v1/sales/catalog-items')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .set('X-Organization-Id', org.organizationId)
          .send({
            name: 'Consulting',
            type: 'service',
            priceAmount: 10000,
            currencyCode: 'USD',
          })
          .expect(201);

        const inv = await request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .set('X-Organization-Id', org.organizationId)
          .send({
            customerId: cust.body.id,
            currencyCode: 'USD',
            dueDate: '2025-01-15',
            items: [{ catalogItemId: catalogItem.body.id, quantity: 1 }],
          })
          .expect(201);

        await request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${inv.body.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .set('X-Organization-Id', org.organizationId)
          .expect(201);

        return { customerId: cust.body.id as string, invoiceId: inv.body.id as string };
      };

      const orgAData = await createPastDueSentInvoice(orgA);
      const orgBData = await createPastDueSentInvoice(orgB);

      // T3: Tenant tokens get 401 on all four platform organization routes
      await request(app.getHttpServer())
        .get('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .get(`/api/v1/platform/organizations/${orgA.organizationId}`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgA.organizationId}/suspend`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .send({ reason: 'Unauthorized attempt' })
        .expect(401);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgA.organizationId}/reactivate`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(401);

      // T3: List & search organizations
      const listRes = await request(app.getHttpServer())
        .get(`/api/v1/platform/organizations?search=${encodeURIComponent(uniquePrefix)}&status=active`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(200);
      expect(listRes.body.data).toHaveLength(2);
      const alphaRow = (listRes.body.data as Array<Record<string, unknown>>).find(
        (o) => o.id === orgA.organizationId,
      );
      expect(alphaRow).toMatchObject({
        name: orgA.organizationName,
        countryCode: 'US',
        baseCurrency: 'USD',
        status: 'active',
        memberCount: 1,
        ownerEmail: orgA.email,
      });
      // Must not expose money figures, invoices, or customers
      expect(alphaRow).not.toHaveProperty('invoices');
      expect(alphaRow).not.toHaveProperty('customers');
      expect(alphaRow).not.toHaveProperty('revenue');

      // T3: Unknown ID -> 404; reactivating active -> 409; short reason -> 400
      const unknownId = randomUUID();
      await request(app.getHttpServer())
        .get(`/api/v1/platform/organizations/${unknownId}`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${unknownId}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: 'Does not exist' })
        .expect(404);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgA.organizationId}/reactivate`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(409);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgA.organizationId}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: 'ab' })
        .expect(400);

      // T3: Suspend Org A
      const suspendReason = 'Non-payment of platform invoice #42';
      const suspendRes = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgA.organizationId}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: suspendReason })
        .expect(200);
      expect(suspendRes.body.status).toBe('suspended');
      expect(suspendRes.body.suspendedReason).toBe(suspendReason);
      expect(suspendRes.body.suspendedAt).toEqual(expect.any(String));

      // Suspending already suspended -> 409
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgA.organizationId}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: 'Second attempt' })
        .expect(409);

      // Filter by status=suspended finds Org A
      const suspendedListRes = await request(app.getHttpServer())
        .get(`/api/v1/platform/organizations?search=${encodeURIComponent(uniquePrefix)}&status=suspended`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(200);
      expect(suspendedListRes.body.data).toHaveLength(1);
      expect(suspendedListRes.body.data[0].id).toBe(orgA.organizationId);

      // Detail endpoint shows members and suspension reason/date
      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/platform/organizations/${orgA.organizationId}`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(200);
      expect(detailRes.body.suspendedReason).toBe(suspendReason);
      expect(detailRes.body.members).toEqual([
        expect.objectContaining({ email: orgA.email, role: 'owner' }),
      ]);

      // Audit log entry written in the same transaction
      const auditRes = await request(app.getHttpServer())
        .get('/api/v1/platform/audit-logs?page=1&pageSize=20')
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(200);
      const suspendAudit = (
        auditRes.body.data as Array<{
          action: string;
          entityId: string;
          metadata?: { reason?: string };
        }>
      ).find(
        (row) =>
          row.action === 'platform.organization_suspended' &&
          row.entityId === orgA.organizationId,
      );
      expect(suspendAudit).toBeDefined();
      expect(suspendAudit?.metadata?.reason).toBe(suspendReason);

      // T2: Discover ALL non-GET routes behind OrganizationContextGuard and assert EVERY ONE returns 403 ORGANIZATION_SUSPENDED
      // Uses orgA.accessToken which was issued BEFORE suspension!
      const nonGetRoutes = discoverNonGetOrgGuardedRoutes(app);
      expect(nonGetRoutes.length).toBeGreaterThanOrEqual(20);

      for (const route of nonGetRoutes) {
        const methodLower = route.method.toLowerCase() as 'post' | 'patch' | 'put' | 'delete';
        const res = await request(app.getHttpServer())
          [methodLower](route.path)
          .set('Authorization', `Bearer ${orgA.accessToken}`)
          .set('X-Organization-Id', orgA.organizationId)
          .send({});
        expect(
          { route: `${route.method} ${route.path}`, status: res.status, code: res.body?.code },
        ).toEqual({
          route: `${route.method} ${route.path}`,
          status: 403,
          code: 'ORGANIZATION_SUSPENDED',
        });
      }

      // T2: Invitation acceptance (not behind OrganizationContextGuard) is also refused with 403 ORGANIZATION_SUSPENDED
      const acceptRes = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${invitationId}/accept`)
        .set('Authorization', `Bearer ${inviteeToken}`)
        .expect(403);
      expect(acceptRes.body.code).toBe('ORGANIZATION_SUSPENDED');

      // T2: Reads and PDF download URL succeed on suspended Org A, and GET /organizations/current returns status (never reason)
      const currentOrgRes = await request(app.getHttpServer())
        .get('/api/v1/organizations/current')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('X-Organization-Id', orgA.organizationId)
        .expect(200);
      expect(currentOrgRes.body.status).toBe('suspended');
      expect(currentOrgRes.body).not.toHaveProperty('reason');
      expect(currentOrgRes.body).not.toHaveProperty('suspendedReason');

      const pdfRes = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${orgAData.invoiceId}/pdf`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('X-Organization-Id', orgA.organizationId)
        .expect(200);
      expect(pdfRes.body.url).toEqual(expect.any(String));

      // T2: Sign-in and refresh still work for Org A's user
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: orgA.refreshToken })
        .expect(200);

      // T2: Org B is completely unaffected (writes succeed)
      await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .set('X-Organization-Id', orgB.organizationId)
        .send({ fullName: 'Org B Still Active', email: uniqueEmail('orgb-cust') })
        .expect(201);

      // T2: Overdue job skips suspended Org A, processes active Org B
      await overdueService.run();
      const orgAInvoiceWhileSuspended = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${orgAData.invoiceId}`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('X-Organization-Id', orgA.organizationId)
        .expect(200);
      expect(orgAInvoiceWhileSuspended.body.status).toBe('sent');

      const orgBInvoiceAfterRun = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${orgBData.invoiceId}`)
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .set('X-Organization-Id', orgB.organizationId)
        .expect(200);
      expect(orgBInvoiceAfterRun.body.status).toBe('overdue');

      // T3: Reactivate Org A
      const reactivateRes = await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${orgA.organizationId}/reactivate`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(200);
      expect(reactivateRes.body.status).toBe('active');
      expect(reactivateRes.body.suspendedReason).toBeNull();

      // T2: After reactivation, writes work again AND overdue job processes Org A on next run
      await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('X-Organization-Id', orgA.organizationId)
        .send({ fullName: 'Org A Back Active', email: uniqueEmail('orga-reactivated') })
        .expect(201);

      await overdueService.run();
      const orgAInvoiceAfterReactivate = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${orgAData.invoiceId}`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('X-Organization-Id', orgA.organizationId)
        .expect(200);
      expect(orgAInvoiceAfterReactivate.body.status).toBe('overdue');
    });
  });

  describe('T5: Paginated endpoints cap page and return 400 above max', () => {
    it('returns 400 (never 500) for page=1e20 on every paginated endpoint', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/platform/audit-logs?page=1e20')
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(400);

      await request(app.getHttpServer())
        .get('/api/v1/platform/organizations?page=1e20')
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(400);

      const org = await registerAndCreateOrg(`PageCap-${randomUUID().slice(0, 6)}`);
      await request(app.getHttpServer())
        .get('/api/v1/reports/customers?page=1e20')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .set('X-Organization-Id', org.organizationId)
        .expect(400);
    });
  });

  describe('Rework 1 (R1, R2, R3)', () => {
    it('R1: serializes 8 parallel suspends and 8 parallel reactivates across multiple new businesses (exactly one 200 and one audit entry each)', async () => {
      const orgs = await Promise.all([
        registerAndCreateOrg(`RaceBiz-1-${randomUUID().slice(0, 6)}`),
        registerAndCreateOrg(`RaceBiz-2-${randomUUID().slice(0, 6)}`),
        registerAndCreateOrg(`RaceBiz-3-${randomUUID().slice(0, 6)}`),
      ]);

      for (const org of orgs) {
        const suspendResponses = await Promise.all(
          Array.from({ length: 8 }, (_, idx) =>
            request(app.getHttpServer())
              .post(`/api/v1/platform/organizations/${org.organizationId}/suspend`)
              .set('Authorization', `Bearer ${platformToken}`)
              .send({ reason: `Parallel suspend reason #${idx + 1}` }),
          ),
        );

        const statuses = suspendResponses.map((r) => r.status).sort((a, b) => a - b);
        expect(statuses).toEqual([200, 409, 409, 409, 409, 409, 409, 409]);

        const suspendAudits: Array<{ count: string }> = await ownerDataSource.query(
          `SELECT COUNT(*)::text AS count
           FROM platform_audit_logs
           WHERE entity_id = $1 AND action = 'platform.organization_suspended'`,
          [org.organizationId],
        );
        expect(Number(suspendAudits[0].count)).toBe(1);

        const reactivateResponses = await Promise.all(
          Array.from({ length: 8 }, () =>
            request(app.getHttpServer())
              .post(`/api/v1/platform/organizations/${org.organizationId}/reactivate`)
              .set('Authorization', `Bearer ${platformToken}`),
          ),
        );

        const reactivateStatuses = reactivateResponses.map((r) => r.status).sort((a, b) => a - b);
        expect(reactivateStatuses).toEqual([200, 409, 409, 409, 409, 409, 409, 409]);

        const reactivateAudits: Array<{ count: string }> = await ownerDataSource.query(
          `SELECT COUNT(*)::text AS count
           FROM platform_audit_logs
           WHERE entity_id = $1 AND action = 'platform.organization_reactivated'`,
          [org.organizationId],
        );
        expect(Number(reactivateAudits[0].count)).toBe(1);
      }
    });

    it('R2: returns accurate createdAt within 1 minute of real time when DB session timezone differs from Node timezone', async () => {
      // Pick a DB timezone guaranteed to differ from Node's local timezone by >= 2 hours.
      const nodeOffsetMin = new Date().getTimezoneOffset();
      const differentDbTz = nodeOffsetMin === 0 ? 'Pacific/Auckland' : 'UTC';

      const withTz = (rawUrl: string): string => {
        const parsed = new URL(rawUrl);
        parsed.searchParams.set('options', `-c timezone=${differentDbTz}`);
        return parsed.toString();
      };

      const origDbUrl = process.env.DATABASE_URL!;
      const origPlatformDbUrl = process.env.PLATFORM_DATABASE_URL!;
      process.env.DATABASE_URL = withTz(origDbUrl);
      process.env.PLATFORM_DATABASE_URL = withTz(origPlatformDbUrl);

      let tzApp: INestApplication<App> | undefined;
      try {
        const moduleFixture: TestingModule = await Test.createTestingModule({
          imports: [AppModule],
        }).compile();

        tzApp = moduleFixture.createNestApplication();
        tzApp.setGlobalPrefix('api/v1');
        tzApp.useGlobalPipes(
          new ValidationPipe({
            whitelist: true,
            forbidNonWhitelisted: true,
            transform: true,
          }),
        );
        await tzApp.init();
        await tzApp.listen(0);

        const beforeMs = Date.now();
        const orgName = `TzCheck-${randomUUID().slice(0, 8)}`;
        const reg = await request(tzApp.getHttpServer())
          .post('/api/v1/auth/register')
          .send({
            email: uniqueEmail('tz-user'),
            password: 'TzSecretPassword!1',
            fullName: 'TZ Owner',
          })
          .expect(201);

        const createdOrg = await request(tzApp.getHttpServer())
          .post('/api/v1/organizations')
          .set('Authorization', `Bearer ${reg.body.accessToken as string}`)
          .send({ name: orgName, countryCode: 'US', baseCurrency: 'USD' })
          .expect(201);
        const orgId = createdOrg.body.id as string;

        const listRes = await request(tzApp.getHttpServer())
          .get(`/api/v1/platform/organizations?search=${encodeURIComponent(orgName)}`)
          .set('Authorization', `Bearer ${platformToken}`)
          .expect(200);
        const listRow = (listRes.body.data as Array<{ id: string; createdAt: string }>).find(
          (r) => r.id === orgId,
        );
        expect(listRow).toBeDefined();
        expect(Math.abs(new Date(listRow!.createdAt).getTime() - beforeMs)).toBeLessThan(60_000);

        const detailRes = await request(tzApp.getHttpServer())
          .get(`/api/v1/platform/organizations/${orgId}`)
          .set('Authorization', `Bearer ${platformToken}`)
          .expect(200);
        expect(Math.abs(new Date(detailRes.body.createdAt as string).getTime() - beforeMs)).toBeLessThan(
          60_000,
        );
        expect(
          Math.abs(new Date(detailRes.body.members[0].createdAt as string).getTime() - beforeMs),
        ).toBeLessThan(60_000);
      } finally {
        process.env.DATABASE_URL = origDbUrl;
        process.env.PLATFORM_DATABASE_URL = origPlatformDbUrl;
        if (tzApp) {
          await tzApp.close();
        }
      }
    });

    it('R3: rejects NUL characters in search and suspension reason with 400 (never 500)', async () => {
      const org = await registerAndCreateOrg(`NulCheck-${randomUUID().slice(0, 6)}`);

      await request(app.getHttpServer())
        .get('/api/v1/platform/organizations?search=abc%00def')
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org.organizationId}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: 'Invalid\u0000reason' })
        .expect(400);
    });

    it('REVIEW-011 R10: GET /organizations/can-create returns false for owner of suspended business and true for member of suspended business', async () => {
      const org = await registerAndCreateOrg(`CanCreate-${randomUUID().slice(0, 6)}`);
      const meRes = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200);
      const member = await inviteAndAcceptMember(
        app,
        {
          organizationId: org.organizationId,
          organizationName: org.organizationName,
          accessToken: org.accessToken,
          userId: meRes.body.id as string,
          email: org.email,
        },
        MembershipRole.MEMBER,
      );
      const memberToken = member.accessToken;

      // Before suspension: owner can create
      const ownerBefore = await request(app.getHttpServer())
        .get('/api/v1/organizations/can-create')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200);
      expect(ownerBefore.body.canCreate).toBe(true);

      // Suspend the business
      await request(app.getHttpServer())
        .post(`/api/v1/platform/organizations/${org.organizationId}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ reason: 'R10 can-create verification' })
        .expect(200);

      // Owner of suspended business -> canCreate: false
      const ownerAfter = await request(app.getHttpServer())
        .get('/api/v1/organizations/can-create')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200);
      expect(ownerAfter.body.canCreate).toBe(false);
      expect(ownerAfter.body.reason).toMatch(/suspended/i);

      // Member of suspended business (owns no suspended business) -> canCreate: true
      const memberAfter = await request(app.getHttpServer())
        .get('/api/v1/organizations/can-create')
        .set('Authorization', `Bearer ${memberToken}`)
        .expect(200);
      expect(memberAfter.body.canCreate).toBe(true);
    });
  });
});
