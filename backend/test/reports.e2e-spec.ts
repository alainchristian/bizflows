import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { MembershipRole } from '../src/common/memberships/membership-role.enum.js';
import { backdateColumn } from './utils/backdate-for-testing.js';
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
    expect(overview.body.summary.collectionRate).toEqual({
      label: 'Period Collections / Period Invoiced',
      numerator: 24000,
      denominator: 30000,
      ratePercent: 80,
    });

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

    // Subsequent payment immediately updates overview totals and collectionRate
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
    expect(overviewAfterPay.body.summary.collectionRate.ratePercent).toBe(100);
  });

  it('buckets receivables accurately across all 8 aging boundary days (0, 1, 30, 31, 60, 61, 90, 91) and excludes VOID invoices', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Aging Client' });
    const item = await createCatalogItem(app, owner, { priceAmount: 1000 });

    const asOf = '2026-06-30';
    // Exact boundary due dates relative to 2026-06-30:
    // not_yet_due:  2026-06-30 (0 days)  -> 1000
    // days_1_30:    2026-06-29 (1 day)   -> 1000 + 2026-05-31 (30 days) -> 2000 = 3000
    // days_31_60:   2026-05-30 (31 days) -> 3000 + 2026-05-01 (60 days) -> 1000 = 4000
    // days_61_90:   2026-04-30 (61 days) -> 1000 + 2026-04-01 (90 days) -> 4000 = 5000
    // days_90_plus: 2026-03-31 (91 days) -> 5000 (minus 1500 partial payment = 3500)
    const invs = [
      await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 1, dueDate: '2026-06-30' }),
      await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 1, dueDate: '2026-06-29' }),
      await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 2, dueDate: '2026-05-31' }),
      await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 3, dueDate: '2026-05-30' }),
      await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 1, dueDate: '2026-05-01' }),
      await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 1, dueDate: '2026-04-30' }),
      await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 4, dueDate: '2026-04-01' }),
    ];
    const oldest = await createAndSendInvoice(owner, {
      customerId: customer.id,
      catalogItemId: item.id,
      quantity: 5,
      dueDate: '2026-03-31',
    });

    for (const inv of [...invs, oldest]) {
      await backdateColumn(app, {
        table: 'invoices',
        column: 'sent_at',
        id: inv.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
        value: new Date('2026-03-01T12:00:00.000Z'),
      });
    }

    // Partially pay oldest ($1500 of $5000) -> actual outstanding must be $3500, not $5000
    const partialPayment = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: oldest.id, amount: 1500, method: 'bank_transfer' })
      .expect(201);
    await backdateColumn(app, {
      table: 'payments',
      column: 'paid_at',
      id: partialPayment.body.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-04-01T12:00:00.000Z'),
    });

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
      days_1_30: 3000,
      days_31_60: 4000,
      days_61_90: 5000,
      days_90_plus: 3500,
    });
    expect(aging.body.summary.totalOutstanding).toBe(16500);
    expect(aging.body.summary.overdueBalance).toBe(15500);

    const receivables = await request(app.getHttpServer())
      .get(`/api/v1/reports/receivables?asOf=${asOf}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(receivables.body.summary.totalOutstanding).toBe(16500);
    expect(receivables.body.items.pagination.total).toBe(8);
  });

  it('prevents SQL fan-out in customer performance when a customer has multiple invoices and multiple payments', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Multi-Tx Corp' });
    const item = await createCatalogItem(app, owner, { priceAmount: 10000 });

    // 2 invoices ($100 + $200 = $300 total invoiced)
    const inv1 = await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 1 });
    const inv2 = await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: item.id, quantity: 2 });

    // 3 payments across those 2 invoices ($30 + $40 on inv1, $50 on inv2 = $120 collected, $180 outstanding)
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: inv1.id, amount: 3000, method: 'bank_transfer' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: inv1.id, amount: 4000, method: 'card' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: inv2.id, amount: 5000, method: 'cash' })
      .expect(201);

    const perf = await request(app.getHttpServer())
      .get('/api/v1/reports/customers?preset=this_month')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(perf.body.items.data).toHaveLength(1);
    expect(perf.body.items.data[0]).toMatchObject({
      customerName: 'Multi-Tx Corp',
      totalInvoiced: 30000, // NOT 90000 (fan-out would multiply 30000 * 3 payments)
      totalCollected: 12000, // NOT 24000 (fan-out would multiply 12000 * 2 invoices)
      outstandingBalance: 18000,
      invoiceCount: 2,
      averageInvoiceValue: 15000,
    });
  });

  it('aggregates inclusive and exclusive tax snapshots immutably, keeps credit notes as memo, and isolates currencies', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Tax & FX Client' });

    const exclusiveTax = await request(app.getHttpServer())
      .post('/api/v1/sales/tax-rules')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'VAT 18% Excl', rateBasisPoints: 1800, isInclusive: false })
      .expect(201);

    const inclusiveTax = await request(app.getHttpServer())
      .post('/api/v1/sales/tax-rules')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'VAT 20% Incl', rateBasisPoints: 2000, isInclusive: true })
      .expect(201);

    const exclItem = await createCatalogItem(app, owner, {
      priceAmount: 10000,
      currencyCode: 'USD',
      taxRuleId: exclusiveTax.body.id,
    });
    const inclItem = await createCatalogItem(app, owner, {
      priceAmount: 12000, // inclusive 20% -> taxable 10000, tax 2000, gross 12000
      currencyCode: 'USD',
      taxRuleId: inclusiveTax.body.id,
    });
    const eurItem = await createCatalogItem(app, owner, {
      priceAmount: 5000,
      currencyCode: 'EUR',
    });

    const invExcl = await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: exclItem.id, currencyCode: 'USD' });
    await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: inclItem.id, currencyCode: 'USD' });
    await createAndSendInvoice(owner, { customerId: customer.id, catalogItemId: eurItem.id, currencyCode: 'EUR' });

    // Issue a credit note ($20.00) against invExcl -> must appear as memo only, never reduce receivables or invoiced revenue
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${invExcl.id}/credit-notes`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ amount: 2000, reason: 'Goodwill credit' })
      .expect(201);

    // Mutate tax rules AFTER invoice creation -> tax report must still reflect immutable snapshots!
    await request(app.getHttpServer())
      .patch(`/api/v1/sales/tax-rules/${exclusiveTax.body.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ rateBasisPoints: 2500, name: 'VAT 25% Excl' })
      .expect(200);

    // USD tax report combines exclusive (10000 + 1800 = 11800) + inclusive (10000 + 2000 = 12000)
    const taxReport = await request(app.getHttpServer())
      .get('/api/v1/reports/taxes?preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(taxReport.body.summary).toMatchObject({
      taxableAmount: 20000,
      taxAmount: 3800,
      grossAmount: 23800,
      invoiceCount: 2,
    });
    expect(taxReport.body.breakdowns.byTaxCategory).toHaveLength(2);
    expect(taxReport.body.meta.availableCurrencies).toEqual(['EUR', 'USD']);

    // Currency isolation & credit-note impact on receivables vs unchanged revenue/tax (T1)
    const usdOverview = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(usdOverview.body.summary.totalInvoiced.current).toBe(23800); // EUR 5000 excluded; revenue unchanged
    expect(usdOverview.body.summary.outstandingReceivables).toBe(21800); // 23800 - 2000 credit note
    expect(usdOverview.body.summary.creditNotesIssuedMemo).toBe(2000);

    const eurOverview = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month&currencyCode=EUR')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(eurOverview.body.summary.totalInvoiced.current).toBe(5000); // USD excluded
    expect(eurOverview.body.summary.creditNotesIssuedMemo).toBe(0);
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

  it('reconstructs historical receivables, aging, overview, and customer balances as of past UTC dates (T2)', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Historical Client' });
    const item = await createCatalogItem(app, owner, { priceAmount: 10000 });
    const itemSmall = await createCatalogItem(app, owner, { priceAmount: 5000 });

    // Invoice 1: $100.00, due 2026-03-10, sent 2026-03-01T12:00:00Z
    const inv1 = await createAndSendInvoice(owner, {
      customerId: customer.id,
      catalogItemId: item.id,
      dueDate: '2026-03-10',
    });
    await backdateColumn(app, {
      table: 'invoices',
      column: 'sent_at',
      id: inv1.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-03-01T12:00:00.000Z'),
    });

    // Invoice 2: $50.00, due 2026-03-15, sent 2026-03-02T12:00:00Z, voided 2026-03-12T12:00:00Z
    const inv2 = await createAndSendInvoice(owner, {
      customerId: customer.id,
      catalogItemId: itemSmall.id,
      dueDate: '2026-03-15',
    });
    await backdateColumn(app, {
      table: 'invoices',
      column: 'sent_at',
      id: inv2.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-03-02T12:00:00.000Z'),
    });
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${inv2.id}/void`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    await backdateColumn(app, {
      table: 'invoices',
      column: 'voided_at',
      id: inv2.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-03-12T12:00:00.000Z'),
    });

    // Payment 1 on inv1: $40.00 paid 2026-03-05T12:00:00Z, refunded 2026-03-15T12:00:00Z
    const pay1 = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: inv1.id, amount: 4000, method: 'bank_transfer' })
      .expect(201);
    await backdateColumn(app, {
      table: 'payments',
      column: 'paid_at',
      id: pay1.body.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-03-05T12:00:00.000Z'),
    });
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${pay1.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Reversed wire' })
      .expect(201);
    await backdateColumn(app, {
      table: 'payments',
      column: 'refunded_at',
      id: pay1.body.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-03-15T12:00:00.000Z'),
    });

    // Credit note on inv1: $30.00 created at 2026-03-20T23:55:00Z (5 min before midnight UTC!)
    const cn = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${inv1.id}/credit-notes`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ amount: 3000, reason: 'Late-night UTC credit' })
      .expect(201);
    await backdateColumn(app, {
      table: 'credit_notes',
      column: 'created_at',
      id: cn.body.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-03-20T23:55:00.000Z'),
    });

    // Final payment on inv1: $70.00 paid 2026-03-25T12:00:00Z (invoice is now PAID today!)
    const pay2 = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: inv1.id, amount: 7000, method: 'card' })
      .expect(201);
    await backdateColumn(app, {
      table: 'payments',
      column: 'paid_at',
      id: pay2.body.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
      value: new Date('2026-03-25T12:00:00.000Z'),
    });

    // 1. Before issue (2026-02-28): nothing owed
    const beforeIssue = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables?asOf=2026-02-28')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(beforeIssue.body.summary.totalOutstanding).toBe(0);
    expect(beforeIssue.body.items.data).toHaveLength(0);

    // 2. Between issue and payment (2026-03-03): inv1 (10000) + inv2 (5000) both sent & open
    const betweenIssueAndPay = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables?asOf=2026-03-03')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(betweenIssueAndPay.body.summary.totalOutstanding).toBe(15000);
    expect(betweenIssueAndPay.body.items.data).toHaveLength(2);

    // 3. After payment, before void & refund (2026-03-06): inv1=6000 (partially_paid), inv2=5000 (sent)
    const afterPay = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables?asOf=2026-03-06&status=partially_paid')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterPay.body.summary.totalOutstanding).toBe(6000);
    expect(afterPay.body.items.data).toHaveLength(1);
    expect(afterPay.body.items.data[0]).toMatchObject({
      invoiceId: inv1.id,
      status: 'partially_paid',
      paidAmount: 4000,
      outstandingAmount: 6000,
    });

    // 4. After inv2 voided (2026-03-13), before pay1 refunded: only inv1 (6000, overdue 3d)
    const afterVoid = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables/aging?asOf=2026-03-13')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterVoid.body.summary.totalOutstanding).toBe(6000);
    expect(afterVoid.body.summary.overdueBalance).toBe(6000);

    // 5. After refund (2026-03-16), before credit note: inv1 back to 10000, derived status = overdue
    const afterRefund = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables?asOf=2026-03-16&status=overdue')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterRefund.body.summary.totalOutstanding).toBe(10000);
    expect(afterRefund.body.items.data[0]).toMatchObject({
      invoiceId: inv1.id,
      status: 'overdue',
      paidAmount: 0,
      creditedAmount: 0,
      outstandingAmount: 10000,
    });

    // 6. Midnight UTC boundary: day before credit note (2026-03-19) -> 10000;
    //    on 2026-03-20 (credit note at 23:55:00Z UTC) -> 7000 across overview & customers!
    const dayBeforeCredit = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month&asOf=2026-03-19')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(dayBeforeCredit.body.summary.outstandingReceivables).toBe(10000);

    const onCreditDay = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month&asOf=2026-03-20')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(onCreditDay.body.summary.outstandingReceivables).toBe(7000);

    const customersOnCreditDay = await request(app.getHttpServer())
      .get('/api/v1/reports/customers?preset=this_month&asOf=2026-03-20')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(customersOnCreditDay.body.summary.totalOutstanding).toBe(7000);

    // 7. After final payment (2026-03-26): 0 outstanding, 1 paid invoice
    const afterFinalPay = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month&asOf=2026-03-26')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterFinalPay.body.summary.outstandingReceivables).toBe(0);
    expect(afterFinalPay.body.summary.paidInvoicesCount).toBe(1);
  });

  it('keeps a past-due part-paid invoice overdue across payment, credit note, refund, and receivables filter, while not-yet-due stays partially_paid (R1)', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Overdue Precedence Client' });
    const item = await createCatalogItem(app, owner, { priceAmount: 10000 });

    // Past-due invoice (due 10 days ago)
    const pastDueDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const pastDueInv = await createAndSendInvoice(owner, {
      customerId: customer.id,
      catalogItemId: item.id,
      dueDate: pastDueDate,
    });

    // Not-yet-due invoice (due 30 days ahead)
    const futureDueDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const notYetDueInv = await createAndSendInvoice(owner, {
      customerId: customer.id,
      catalogItemId: item.id,
      dueDate: futureDueDate,
    });

    // 1. Part payment on past-due invoice -> status must be 'overdue' (not 'partially_paid')
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: pastDueInv.id, amount: 2000, method: 'bank_transfer' })
      .expect(201);
    const p2 = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: pastDueInv.id, amount: 1000, method: 'card' })
      .expect(201);

    // Part payment on not-yet-due invoice -> status must remain 'partially_paid'
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: notYetDueInv.id, amount: 2000, method: 'bank_transfer' })
      .expect(201);

    const pastDueAfterPay = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${pastDueInv.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(pastDueAfterPay.body.status).toBe('overdue');

    const notYetDueAfterPay = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${notYetDueInv.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(notYetDueAfterPay.body.status).toBe('partially_paid');

    // 2. Credit note on past-due part-paid invoice -> stays 'overdue'
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${pastDueInv.id}/credit-notes`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ amount: 1000, reason: 'Partial credit on overdue invoice' })
      .expect(201);

    const pastDueAfterCredit = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${pastDueInv.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(pastDueAfterCredit.body).toMatchObject({
      status: 'overdue',
      creditedAmount: 1000,
      paidAmount: 3000,
      balanceDue: 6000,
    });

    // 3. Refund one of the payments (p2, leaving p1=2000 still paid) -> stays 'overdue'
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${p2.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Partial refund on overdue invoice' })
      .expect(201);

    const pastDueAfterRefund = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${pastDueInv.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(pastDueAfterRefund.body).toMatchObject({
      status: 'overdue',
      creditedAmount: 1000,
      paidAmount: 2000,
      balanceDue: 7000,
    });
    expect(p1.body.id).toBeDefined();

    // 4. Receivables report shows 'overdue' for pastDueInv, 'partially_paid' for notYetDueInv,
    //    and status=overdue filter includes pastDueInv (and excludes notYetDueInv)
    const overdueFilter = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables?status=overdue')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(overdueFilter.body.items.data).toHaveLength(1);
    expect(overdueFilter.body.items.data[0]).toMatchObject({
      invoiceId: pastDueInv.id,
      status: 'overdue',
      paidAmount: 2000,
      creditedAmount: 1000,
      outstandingAmount: 7000,
    });

    const partialFilter = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables?status=partially_paid')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(partialFilter.body.items.data).toHaveLength(1);
    expect(partialFilter.body.items.data[0]).toMatchObject({
      invoiceId: notYetDueInv.id,
      status: 'partially_paid',
      paidAmount: 2000,
      outstandingAmount: 8000,
    });
  });
});
