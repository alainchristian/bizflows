import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { SystemDataSourceService } from '../src/common/database/system-data-source.service.js';
import { formatDateInTimezone } from '../src/common/intl/reference-data.js';
import { MembershipRole } from '../src/common/memberships/membership-role.enum.js';
import { OverdueInvoicesService } from '../src/invoicing/jobs/overdue-invoices.service.js';
import { createCatalogItem, createCustomer } from './utils/sales-fixtures.js';
import { inviteAndAcceptMember, verifyUserEmailThroughApi } from './utils/tenant-fixtures.js';

const execFileAsync = promisify(execFile);

function getMigrationTestDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}@worldwide.test`;
}

describe('Worldwide use — countries, currencies, time zones, and per-currency plan prices (e2e)', () => {
  let app: INestApplication<App>;
  let ownerDataSource: DataSource;
  let appDataSource: DataSource;
  let systemDataSource: SystemDataSourceService;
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

    appDataSource = app.get(DataSource);
    systemDataSource = app.get(SystemDataSourceService);
    overdueService = app.get(OverdueInvoicesService);

    const platformEmail = uniqueEmail('plat-ww-owner');
    const platformPassword = 'WorldwidePlatformPass!2026';
    const scriptPath = path.resolve(
      process.cwd(),
      'src/platform/scripts/create-platform-owner.ts',
    );
    const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
    await execFileAsync(
      process.execPath,
      [tsxCli, scriptPath, '--email', platformEmail, '--name', 'Worldwide Owner'],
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
    await ownerDataSource.query(`DELETE FROM plan_prices WHERE currency <> 'USD'`);
    await ownerDataSource.query(`UPDATE plan_prices SET monthly_price = NULL`);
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
    return {
      email,
      accessToken: res.body.accessToken as string,
      userId: res.body.user.id as string,
    };
  }

  it('E1: accepts worldwide countries/currencies, rejects unknown codes and >2-decimal currencies', async () => {
    const user = await registerUser('e1-user');

    // Unknown country code -> 400
    await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'Bad Country', countryCode: 'ZZ', baseCurrency: 'USD', timezone: 'UTC' })
      .expect(400);

    // Unknown currency -> 400
    await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'Bad Currency', countryCode: 'JP', baseCurrency: 'ZZZ', timezone: 'Asia/Tokyo' })
      .expect(400);

    // >2-decimal currency (KWD) -> 400
    await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'Kuwait 3dec', countryCode: 'KW', baseCurrency: 'KWD', timezone: 'Asia/Kuwait' })
      .expect(400);

    // Invalid IANA timezone -> 400
    await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'Bad TZ', countryCode: 'JP', baseCurrency: 'JPY', timezone: 'Mars/Olympus' })
      .expect(400);

    // Valid Japan / JPY / Asia/Tokyo -> 201
    const ok = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        name: 'Tokyo Goods KK',
        countryCode: 'JP',
        baseCurrency: 'JPY',
        timezone: 'Asia/Tokyo',
      })
      .expect(201);
    expect(ok.body.countryCode).toBe('JP');
    expect(ok.body.baseCurrency).toBe('JPY');
  });

  it('E4: owner can edit timezone, non-owner cannot, overdue job and reports respect business timezone and fall back invalid stored zone to UTC', async () => {
    const owner = await registerUser('e4-owner');
    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        name: 'NY Studio LLC',
        countryCode: 'US',
        baseCurrency: 'USD',
        timezone: 'America/New_York',
      })
      .expect(201);
    const orgId = orgRes.body.id as string;

    // Owner updates timezone to Asia/Tokyo -> 200
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: 'Asia/Tokyo' })
      .expect(200);

    // Invalid timezone rejected -> 400
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: 'Not/A_Zone' })
      .expect(400);

    // Admin (non-owner) cannot change timezone -> 403
    const tenantCtx = {
      organizationId: orgId,
      organizationName: 'NY Studio LLC',
      accessToken: owner.accessToken,
      userId: owner.userId,
      email: owner.email,
    };
    const admin = await inviteAndAcceptMember(app, tenantCtx, MembershipRole.ADMIN);
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: 'Europe/London' })
      .expect(403);

    // Create customer & item, send an invoice timestamped on a DST boundary day in America/New_York
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: 'America/New_York' })
      .expect(200);

    const customer = await createCustomer(app, tenantCtx, {
      name: 'DST Customer',
      email: 'dst@worldwide.test',
    });
    const item = await createCatalogItem(app, tenantCtx, {
      priceAmount: 10000,
      currencyCode: 'USD',
    });

    const inv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2020-01-01',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(201);

    // Place sent_at at 2026-03-09T03:30:00Z -> still 2026-03-08 23:30 EDT in America/New_York (after spring-forward DST),
    // but 2026-03-09 12:30 JST in Asia/Tokyo!
    await ownerDataSource.query(
      `UPDATE invoices SET sent_at = '2026-03-09T03:30:00.000Z' WHERE id = $1`,
      [inv.id],
    );

    const nyRev = await request(app.getHttpServer())
      .get('/api/v1/reports/revenue?preset=custom&from=2026-03-08&to=2026-03-08&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(200);
    expect(nyRev.body.meta.period.timezone).toBe('America/New_York');
    expect(nyRev.body.summary.invoicedTotal.current).toBe(10000);
    expect(nyRev.body.series.points).toEqual([
      { bucket: '2026-03-08', amount: 10000, count: 1 },
    ]);

    // Switch org to Asia/Tokyo: the same UTC instant belongs to 2026-03-09!
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: 'Asia/Tokyo' })
      .expect(200);

    const tokyoRev8 = await request(app.getHttpServer())
      .get('/api/v1/reports/revenue?preset=custom&from=2026-03-08&to=2026-03-08&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(200);
    expect(tokyoRev8.body.meta.period.timezone).toBe('Asia/Tokyo');
    expect(tokyoRev8.body.summary.invoicedTotal.current).toBe(0);

    const tokyoRev9 = await request(app.getHttpServer())
      .get('/api/v1/reports/revenue?preset=custom&from=2026-03-09&to=2026-03-09&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(200);
    expect(tokyoRev9.body.summary.invoicedTotal.current).toBe(10000);
    expect(tokyoRev9.body.series.points).toEqual([
      { bucket: '2026-03-09', amount: 10000, count: 1 },
    ]);

    // Corrupt stored timezone in DB -> reports and overdue job safely behave as UTC without throwing
    await ownerDataSource.query(
      `UPDATE organizations SET timezone = 'Broken/Zone' WHERE id = $1`,
      [orgId],
    );
    const fallbackRev = await request(app.getHttpServer())
      .get('/api/v1/reports/revenue?preset=custom&from=2026-03-09&to=2026-03-09&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(200);
    expect(fallbackRev.body.meta.period.timezone).toBe('UTC');
    expect(fallbackRev.body.summary.invoicedTotal.current).toBe(10000);

    const overdueResult = await overdueService.run();
    expect(overdueResult.transitionedIds).toContain(inv.id);
    expect(formatDateInTimezone('2026-03-09T03:30:00.000Z', 'Broken/Zone')).toBe('2026-03-09');
  });

  it('E5: per-currency plan_prices (USD required, add/remove currencies), bigint payment with card method, billing display fallback, and read-only grants for bizflow_app & bizflow_system', async () => {
    // 1. Verify bizflow_app and bizflow_system can SELECT plan_prices, but cannot INSERT/UPDATE/DELETE
    const appSelect = await appDataSource.query(`SELECT plan_code, currency FROM plan_prices LIMIT 1`);
    expect(Array.isArray(appSelect)).toBe(true);
    await expect(
      appDataSource.query(
        `INSERT INTO plan_prices (plan_code, currency, monthly_price) VALUES ('starter', 'EUR', 1000)`,
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      systemDataSource.transaction((q) =>
        q(`UPDATE plan_prices SET monthly_price = 1 WHERE plan_code = 'starter' AND currency = 'USD'`),
      ),
    ).rejects.toThrow(/permission denied/i);

    // 2. Platform owner cannot remove USD from a plan -> 400
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/starter')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ prices: [{ currency: 'EUR', monthlyPrice: 1200 }] })
      .expect(400);

    // 3. Platform owner sets USD + IDR (large-number currency exceeding 32-bit int: 50,000,000 IDR = 5,000,000,000 minor)
    const largeIdrMinor = 5_000_000_000;
    const planUpdated = await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/starter')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        prices: [
          { currency: 'USD', monthlyPrice: 1500 },
          { currency: 'IDR', monthlyPrice: largeIdrMinor },
        ],
      })
      .expect(200);
    expect(planUpdated.body.prices).toEqual([
      { currency: 'USD', monthlyPrice: 1500 },
      { currency: 'IDR', monthlyPrice: largeIdrMinor },
    ]);

    // 4. Create an IDR business and an EUR business; check billing page currency display
    const idrOwner = await registerUser('e5-idr');
    const idrOrgId = (
      await request(app.getHttpServer())
        .post('/api/v1/organizations')
        .set('Authorization', `Bearer ${idrOwner.accessToken}`)
        .send({
          name: 'Jakarta Craft PT',
          countryCode: 'ID',
          baseCurrency: 'IDR',
          timezone: 'Asia/Jakarta',
        })
        .expect(201)
    ).body.id as string;

    const eurOwner = await registerUser('e5-eur');
    const eurOrgId = (
      await request(app.getHttpServer())
        .post('/api/v1/organizations')
        .set('Authorization', `Bearer ${eurOwner.accessToken}`)
        .send({
          name: 'Berlin Labs GmbH',
          countryCode: 'DE',
          baseCurrency: 'EUR',
          timezone: 'Europe/Berlin',
        })
        .expect(201)
    ).body.id as string;

    const idrBilling = await request(app.getHttpServer())
      .get('/api/v1/organizations/current/billing')
      .set('Authorization', `Bearer ${idrOwner.accessToken}`)
      .set('X-Organization-Id', idrOrgId)
      .expect(200);
    const idrStarter = idrBilling.body.plans.find((p: { code: string }) => p.code === 'starter');
    expect(idrStarter.displayCurrency).toBe('IDR');
    expect(idrStarter.displayMonthlyPrice).toBe(largeIdrMinor);

    const eurBilling = await request(app.getHttpServer())
      .get('/api/v1/organizations/current/billing')
      .set('Authorization', `Bearer ${eurOwner.accessToken}`)
      .set('X-Organization-Id', eurOrgId)
      .expect(200);
    const eurStarter = eurBilling.body.plans.find((p: { code: string }) => p.code === 'starter');
    expect(eurStarter.displayCurrency).toBe('USD');
    expect(eurStarter.displayMonthlyPrice).toBe(1500);

    // 5. Recording payment in EUR (no price configured on starter) -> 409
    await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${eurOrgId}/payments`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        planCode: 'starter',
        currency: 'EUR',
        months: 1,
        method: 'card',
        reference: `NO-EUR-${randomUUID().slice(0, 6)}`,
        amount: 1500,
      })
      .expect(409);

    // 6. Recording large bigint IDR payment via 'card' method -> 201
    const bigPay = await request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${idrOrgId}/payments`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        planCode: 'starter',
        currency: 'IDR',
        months: 2,
        method: 'card',
        reference: `CARD-IDR-${randomUUID().slice(0, 6)}`,
        amount: largeIdrMinor * 2, // 10,000,000,000 (> 32-bit INT MAX!)
      })
      .expect(201);
    expect(bigPay.body.payment.currency).toBe('IDR');
    expect(bigPay.body.payment.method).toBe('card');
    expect(bigPay.body.payment.amount).toBe(largeIdrMinor * 2);

    // 7. Platform owner removes IDR from starter; USD remains
    const removedIdr = await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/starter')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ prices: [{ currency: 'USD', monthlyPrice: 1500 }] })
      .expect(200);
    expect(removedIdr.body.prices).toEqual([{ currency: 'USD', monthlyPrice: 1500 }]);
  });

  it('R3, R4, R5, R6, R7: enforces business timezone on invoice status reconciliation, rejects +05:00 & canonicalizes europe/paris, enforces 0-decimal JPY for tenant catalog/payments/credit-notes, and rejects country aliases & obsolete currencies', async () => {
    const user = await registerUser('rework-r3-r7');

    // R6: Deprecated country alias codes (UK, DY, HV, NH, RH, VD) rejected
    for (const alias of ['UK', 'DY', 'HV', 'NH', 'RH', 'VD']) {
      await request(app.getHttpServer())
        .post('/api/v1/organizations')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ name: `Alias ${alias}`, countryCode: alias, baseCurrency: 'USD', timezone: 'UTC' })
        .expect(400);
    }

    // R7: Obsolete/non-country currencies rejected
    for (const cur of ['HRK', 'SLL', 'ZWL', 'CUC', 'XDR']) {
      await request(app.getHttpServer())
        .post('/api/v1/organizations')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ name: `Obs ${cur}`, countryCode: 'US', baseCurrency: cur, timezone: 'UTC' })
        .expect(400);
    }

    // R4: Offset string '+05:00' rejected
    await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'Offset Org', countryCode: 'JP', baseCurrency: 'JPY', timezone: '+05:00' })
      .expect(400);

    // R4: Lowercase IANA 'europe/paris' accepted and stored canonically as 'Europe/Paris'
    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        name: 'Tokyo & Paris Co',
        countryCode: 'JP',
        baseCurrency: 'JPY',
        timezone: 'europe/paris',
      })
      .expect(201);
    const orgId = orgRes.body.id as string;

    const currentAfterCreate = await request(app.getHttpServer())
      .get('/api/v1/organizations/current')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(200);
    expect(currentAfterCreate.body.timezone).toBe('Europe/Paris');

    // R4: Asia/Kolkata accepted and stored as 'Asia/Kolkata'; +05:00 rejected on PATCH settings
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: '+05:00' })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: 'asia/kolkata' })
      .expect(200);

    const currentKolkata = await request(app.getHttpServer())
      .get('/api/v1/organizations/current')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(200);
    expect(currentKolkata.body.timezone).toBe('Asia/Kolkata');

    // K2: Valid IANA link/alias names accepted by Intl.DateTimeFormat are accepted on PATCH settings
    for (const tz of [
      'America/Argentina/Buenos_Aires',
      'America/Indiana/Indianapolis',
      'America/Nuuk',
      'Atlantic/Faroe',
      'Pacific/Chuuk',
      'Africa/Asmara',
      'US/Eastern',
    ]) {
      await request(app.getHttpServer())
        .patch('/api/v1/organizations/current/settings')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({ timezone: tz })
        .expect(200);
    }

    // R5: Tenant decimal enforcement for 0-decimal JPY (reject 150 = 1.50 JPY on catalog, payment, credit note)
    await request(app.getHttpServer())
      .post('/api/v1/sales/catalog-items')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({
        name: 'Bad Decimal JPY Item',
        type: 'service',
        priceAmount: 150,
        currencyCode: 'JPY',
      })
      .expect(400);

    const jpyItem = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/catalog-items')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({
          name: 'Valid JPY Item',
          type: 'service',
          priceAmount: 100000, // 1000 JPY
          currencyCode: 'JPY',
        })
        .expect(201)
    ).body as { id: string };

    const tenantCtx = {
      organizationId: orgId,
      organizationName: 'Tokyo & Paris Co',
      accessToken: user.accessToken,
      userId: user.userId,
      email: user.email,
    };
    const customer = await createCustomer(app, tenantCtx, {
      name: 'JPY Customer',
      email: 'jpy@worldwide.test',
    });

    // R3: Switch to Pacific/Kiritimati (UTC+14) and create an invoice due yesterday in Pacific/Kiritimati
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({ timezone: 'Pacific/Kiritimati' })
      .expect(200);

    const kiritimatiToday = formatDateInTimezone(new Date(), 'Pacific/Kiritimati');
    const [ky, km, kd] = kiritimatiToday.split('-').map(Number);
    const kiritimatiYesterday = new Date(Date.UTC(ky, km - 1, kd - 1)).toISOString().slice(0, 10);

    const inv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('X-Organization-Id', orgId)
        .send({
          customerId: customer.id,
          currencyCode: 'JPY',
          dueDate: kiritimatiYesterday,
          items: [{ catalogItemId: jpyItem.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(201);

    // R5: Fractional JPY payment (150 = 1.50 JPY) rejected with 400
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({
        invoiceId: inv.id,
        amount: 150,
        method: 'bank_transfer',
      })
      .expect(400);

    // R5: Fractional JPY credit note (150 = 1.50 JPY) rejected with 400
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${inv.id}/credit-notes`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({
        amount: 150,
        reason: 'Fractional JPY test',
      })
      .expect(400);

    // R3: Partial payment on an invoice due yesterday in Pacific/Kiritimati must reconcile to 'overdue', NOT 'partially_paid'
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .send({
        invoiceId: inv.id,
        amount: 10000, // 100 JPY
        method: 'bank_transfer',
      })
      .expect(201);

    const invAfterPartPay = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${inv.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('X-Organization-Id', orgId)
      .expect(200);
    expect(invAfterPartPay.body.status).toBe('overdue');
  });
});
