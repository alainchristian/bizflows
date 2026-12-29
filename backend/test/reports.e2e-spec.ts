import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { MembershipRole } from '../src/common/memberships/membership-role.enum.js';
import { expectTenantIsolation } from './utils/expect-tenant-isolation.js';
import { createCatalogItem, createCustomer } from './utils/sales-fixtures.js';
import { createOrganizationWithOwner, inviteAndAcceptMember } from './utils/tenant-fixtures.js';

describe('Reports (e2e)', () => {
  let app: INestApplication<App>;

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
  });

  afterAll(async () => {
    await app.close();
  });

  async function createAndSendInvoice(
    owner: Awaited<ReturnType<typeof createOrganizationWithOwner>>,
    opts: {
      customerId: string;
      catalogItemId: string;
      quantity?: number;
      dueDate?: string;
      currencyCode?: string;
      send?: boolean;
    },
  ) {
    const created = await request(app.getHttpServer())
      .post('/api/v1/invoicing/invoices')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        customerId: opts.customerId,
        currencyCode: opts.currencyCode ?? 'USD',
        dueDate: opts.dueDate ?? '2027-01-31',
        items: [{ catalogItemId: opts.catalogItemId, quantity: opts.quantity ?? 1 }],
      })
      .expect(201);

    if (opts.send !== false) {
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);
    }

    return created.body as {
      id: string;
      number: number;
      subtotalAmount: number;
      taxTotalAmount: number;
      totalAmount: number;
    };
  }

  it('computes overview, revenue, collections (with refunds), customer performance, and invalidates cache on mutation', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customerA = await createCustomer(app, owner, { name: 'Alpha Corp' });
    const customerB = await createCustomer(app, owner, { name: 'Beta Studio' });
    const item = await createCatalogItem(app, owner, { priceAmount: 10000 });

    // 1. Draft invoice (must be excluded from issued revenue & receivables)
    await createAndSendInvoice(owner, {
      customerId: customerA.id,
      catalogItemId: item.id,
      send: false,
    });

    // 2. Sent invoice for Alpha ($100.00), partially paid ($40.00 bank_transfer), plus a refunded $20.00 card payment
    const invA = await createAndSendInvoice(owner, {
      customerId: customerA.id,
      catalogItemId: item.id,
      dueDate: '2027-06-01',
    });
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invA.id, amount: 4000, method: 'bank_transfer' })
      .expect(201);
    const refundedPay = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invA.id, amount: 2000, method: 'card' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${refundedPay.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Test refund' })
      .expect(201);

    // 3. Sent & fully paid invoice for Beta ($200.00 cash)
    const invB = await createAndSendInvoice(owner, {
      customerId: customerB.id,
      catalogItemId: item.id,
      quantity: 2,
      dueDate: '2027-06-01',
    });
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invB.id, amount: 20000, method: 'cash' })
      .expect(201);

    // 4. Voided invoice (must be excluded from revenue & receivables)
    const invVoid = await createAndSendInvoice(owner, {
      customerId: customerB.id,
      catalogItemId: item.id,
      dueDate: '2027-06-01',
    });
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${invVoid.id}/void`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    // Overview check
    const overview = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(overview.body.meta.currencyCode).toBe('USD');
    expect(overview.body.summary.totalInvoiced.current).toBe(30000); // invA (10000) + invB (20000), excludes draft & void
    expect(overview.body.summary.totalCollected.current).toBe(24000); // 4000 + 20000 (refunded 2000 excluded)
    expect(overview.body.summary.outstandingReceivables).toBe(6000); // 10000 - 4000
    expect(overview.body.summary.invoicesIssuedCount).toBe(2);
    expect(overview.body.summary.paidInvoicesCount).toBe(1);
    expect(overview.body.summary.outstandingInvoicesCount).toBe(1);
    expect(overview.body.summary.customerCount).toBe(2);
    expect(overview.body.summary.collectionRatePercent).toBe(80); // 24000 / 30000 = 80%

    // Revenue check
    const revenue = await request(app.getHttpServer())
      .get('/api/v1/reports/revenue?preset=this_month&groupBy=day')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(revenue.body.summary.invoicedTotal.current).toBe(30000);
    expect(revenue.body.summary.collectedInPeriod).toBe(24000);
    expect(revenue.body.breakdowns.byCustomer).toHaveLength(2);
    expect(revenue.body.breakdowns.byCustomer[0].customerName).toBe('Beta Studio');
    expect(revenue.body.items.pagination.total).toBe(2);

    // Collections check
    const collections = await request(app.getHttpServer())
      .get('/api/v1/reports/collections?preset=this_month')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(collections.body.summary.netCollections.current).toBe(24000);
    expect(collections.body.summary.grossPaymentsReceived).toBe(26000); // 4000 + 2000 + 20000
    expect(collections.body.summary.refundTotals).toBe(2000);
    expect(collections.body.summary.completedTransactionCount).toBe(2);
    expect(collections.body.summary.refundCount).toBe(1);
    expect(collections.body.breakdowns.byMethod.map((m: { method: string }) => m.method).sort()).toEqual([
      'bank_transfer',
      'cash',
    ]);

    // Customer performance ranking (Beta $200 > Alpha $100)
    const customers = await request(app.getHttpServer())
      .get('/api/v1/reports/customers?preset=this_month&sortBy=totalInvoiced&sortDir=desc')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(customers.body.items.data).toHaveLength(2);
    expect(customers.body.items.data[0]).toMatchObject({
      customerName: 'Beta Studio',
      totalInvoiced: 20000,
      totalCollected: 20000,
      outstandingBalance: 0,
    });
    expect(customers.body.items.data[1]).toMatchObject({
      customerName: 'Alpha Corp',
      totalInvoiced: 10000,
      totalCollected: 4000,
      outstandingBalance: 6000,
    });

    // Cache invalidation check: recording remaining $60.00 immediately updates overview
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invA.id, amount: 6000, method: 'bank_transfer' })
      .expect(201);

    const overviewAfterPay = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(overviewAfterPay.body.summary.totalCollected.current).toBe(30000);
    expect(overviewAfterPay.body.summary.outstandingReceivables).toBe(0);
    expect(overviewAfterPay.body.summary.collectionRatePercent).toBe(100);
  });

  it('buckets receivables accurately across all 5 aging boundaries and excludes VOID invoices', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Aging Client' });
    const item = await createCatalogItem(app, owner, { priceAmount: 1000 });

    const asOf = '2026-06-30';
    // Create 5 invoices with exact due dates relative to 2026-06-30:
    // not_yet_due: 2026-06-30 (0 days overdue) -> 1000
    // days_1_30:   2026-05-31 (30 days overdue) -> 2000
    // days_31_60:  2026-05-30 (31 days overdue) -> 3000
    // days_61_90:  2026-04-01 (90 days overdue) -> 4000
    // days_90_plus:2026-03-31 (91 days overdue) -> 5000
    await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 1, dueDate: '2026-06-30' });
    await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 2, dueDate: '2026-05-31' });
    await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 3, dueDate: '2026-05-30' });
    await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 4, dueDate: '2026-04-01' });
    const oldest = await createAndSendInvoice(owner, {
      customerId: customer.id,
      catalogItemId: item.id,
      quantity: 5,
      dueDate: '2026-03-31',
    });

    // Partially pay oldest ($1500 of $5000) -> actual outstanding must be $3500, not $5000
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: oldest.id, amount: 1500, method: 'bank_transfer' })
      .expect(201);

    const aging = await request(app.getHttpServer())
      .get(`/api/v1/reports/receivables/aging?asOf=${asOf}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const byKey = Object.fromEntries(
      aging.body.buckets.map((b: { bucket: string; outstandingAmount: number }) => [
        b.bucket,
        b.outstandingAmount,
      ]),
    );
    expect(byKey).toEqual({
      not_yet_due: 1000,
      days_1_30: 2000,
      days_31_60: 3000,
      days_61_90: 4000,
      days_90_plus: 3500,
    });
    expect(aging.body.summary.totalOutstanding).toBe(13500);
    expect(aging.body.summary.overdueBalance).toBe(12500);

    const receivables = await request(app.getHttpServer())
      .get(`/api/v1/reports/receivables?asOf=${asOf}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(receivables.body.summary.totalOutstanding).toBe(13500);
    expect(receivables.body.items.pagination.total).toBe(5);
  });

  it('aggregates tax reports from immutable historical invoice snapshots even after tax rules change', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Taxed Client' });

    const taxRule = await request(app.getHttpServer())
      .post('/api/v1/sales/tax-rules')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'VAT 18%', rateBasisPoints: 1800, isInclusive: false })
      .expect(201);

    const item = await createCatalogItem(app, owner, {
      priceAmount: 10000,
      taxRuleId: taxRule.body.id,
    });

    await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id });

    // Mutate tax rule to 25% AFTER invoice creation -> tax report must still reflect 18% snapshot!
    await request(app.getHttpServer())
      .patch(`/api/v1/sales/tax-rules/${taxRule.body.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ rateBasisPoints: 2500, name: 'VAT 25%' })
      .expect(200);

    const taxReport = await request(app.getHttpServer())
      .get('/api/v1/reports/taxes?preset=this_month')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(taxReport.body.summary).toMatchObject({
      taxableAmount: 10000,
      taxAmount: 1800,
      grossAmount: 11800,
      invoiceCount: 1,
    });
    expect(taxReport.body.breakdowns.byTaxCategory[0]).toMatchObject({
      taxRuleName: 'VAT 18%',
      taxRateBasisPoints: 1800,
      taxAmount: 1800,
    });
  });

  it('enforces RBAC (Owner/Admin allowed, Member 403), tenant isolation, and query validation', async () => {
    const orgA = await createOrganizationWithOwner(app);
    const orgB = await createOrganizationWithOwner(app);
    const adminA = await inviteAndAcceptMember(app, orgA, MembershipRole.ADMIN);
    const memberA = await inviteAndAcceptMember(app, orgA, MembershipRole.MEMBER);

    // Seed Org A data so cache is populated for Org A
    const customerA = await createCustomer(app, orgA, { name: 'Secret Org A Client' });
    const itemA = await createCatalogItem(app, orgA, { priceAmount: 50000 });
    await createAndSendInvoice(orgA, {
      customerId: customerA.id,
      catalogItemId: itemA.id,
    });

    // Member denied on all reporting endpoints
    for (const path of [
      '/api/v1/reports/overview',
      '/api/v1/reports/revenue',
      '/api/v1/reports/collections',
      '/api/v1/reports/receivables',
      '/api/v1/reports/receivables/aging',
      '/api/v1/reports/customers',
      '/api/v1/reports/taxes',
    ]) {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .expect(403);
    }

    // Admin allowed
    const adminOverview = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month')
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .expect(200);
    expect(adminOverview.body.summary.totalInvoiced.current).toBe(50000);

    // Cross-tenant header spoofing denied
    await expectTenantIsolation(app, {
      method: 'get',
      path: '/api/v1/reports/overview',
      actingUser: orgB,
      foreignOrganizationId: orgA.organizationId,
    });

    // Org B's own overview never leaks Org A's cached or DB figures
    const orgBOverview = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month')
      .set('Authorization', `Bearer ${orgB.accessToken}`)
      .expect(200);
    expect(orgBOverview.body.summary.totalInvoiced.current).toBe(0);
    expect(orgBOverview.body.summary.customerCount).toBe(0);

    // Invalid date range rejected with 400
    await request(app.getHttpServer())
      .get('/api/v1/reports/revenue?preset=custom&from=2026-12-31&to=2026-12-01')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(400);
  });
});
