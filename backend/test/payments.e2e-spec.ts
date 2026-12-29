import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { MembershipRole } from '../src/common/memberships/membership-role.enum.js';
import { expectTenantIsolation } from './utils/expect-tenant-isolation.js';
import { queryAuditLogs } from './utils/query-audit-logs.js';
import { createCatalogItem, createCustomer } from './utils/sales-fixtures.js';
import { createOrganizationWithOwner, inviteAndAcceptMember } from './utils/tenant-fixtures.js';

describe('Payments (e2e)', () => {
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
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createSentInvoice(owner: Awaited<ReturnType<typeof createOrganizationWithOwner>>) {
    const customer = await createCustomer(app, owner);
    const catalogItem = await createCatalogItem(app, owner, { priceAmount: 10000 });
    const created = await request(app.getHttpServer())
      .post('/api/v1/invoicing/invoices')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        customerId: customer.id,
        currencyCode: 'USD',
        dueDate: '2027-01-31',
        items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    return created.body as { id: string; totalAmount: number };
  }

  it('records partial payment -> full payment, reconciles invoice status, and writes audit logs', async () => {
    const owner = await createOrganizationWithOwner(app);
    const invoice = await createSentInvoice(owner);

    // Partial payment (4000 / 10000)
    const partial = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: invoice.id,
        amount: 4000,
        method: 'bank_transfer',
        providerReference: 'WIRE-001',
      })
      .expect(201);

    expect(partial.body.amount).toBe(4000);
    expect(partial.body.status).toBe('completed');

    const afterPartial = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterPartial.body.status).toBe('partially_paid');

    // Overpayment rejected
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: invoice.id,
        amount: 7000,
        method: 'bank_transfer',
      })
      .expect(400);

    // Payment link works for remaining balance
    const link = await request(app.getHttpServer())
      .post(`/api/v1/payments/invoice/${invoice.id}/link`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    expect(link.body.url).toContain(invoice.id);

    // Remaining payment (6000 / 10000) -> paid
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: invoice.id,
        amount: 6000,
        method: 'card',
      })
      .expect(201);

    const afterFull = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterFull.body.status).toBe('paid');

    const summary = await request(app.getHttpServer())
      .get(`/api/v1/payments/invoice/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(summary.body.paidAmount).toBe(10000);
    expect(summary.body.remainingAmount).toBe(0);
    expect(summary.body.payments).toHaveLength(2);

    const logs = await queryAuditLogs(app, {
      entityId: partial.body.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
    });
    expect(logs.filter((l) => l.action === 'payment.recorded')).toHaveLength(1);
  });

  it('enforces RBAC: member can record a payment, but only owner/admin can refund', async () => {
    const owner = await createOrganizationWithOwner(app);
    const member = await inviteAndAcceptMember(app, owner, MembershipRole.MEMBER);
    const invoice = await createSentInvoice(owner);

    const created = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 5000, method: 'cash' })
      .expect(201);

    // Member denied refund
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${created.body.id}/refund`)
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ reason: 'Test' })
      .expect(403);

    // Owner succeeds refund
    const refunded = await request(app.getHttpServer())
      .post(`/api/v1/payments/${created.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Customer overpaid via wire' })
      .expect(201);
    expect(refunded.body.status).toBe('refunded');
  });

  it('enforces strict tenant isolation on payments', async () => {
    const orgA = await createOrganizationWithOwner(app);
    const orgB = await createOrganizationWithOwner(app);
    const invoiceA = await createSentInvoice(orgA);

    const paymentA = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .send({ invoiceId: invoiceA.id, amount: 2500, method: 'bank_transfer' })
      .expect(201);

    await expectTenantIsolation(app, {
      method: 'get',
      path: '/api/v1/payments',
      actingUser: orgB,
      foreignOrganizationId: orgA.organizationId,
    });
    await expectTenantIsolation(app, {
      method: 'get',
      path: `/api/v1/payments/${paymentA.body.id}`,
      actingUser: orgB,
      foreignOrganizationId: orgA.organizationId,
    });
    await expectTenantIsolation(app, {
      method: 'get',
      path: `/api/v1/payments/invoice/${invoiceA.id}`,
      actingUser: orgB,
      foreignOrganizationId: orgA.organizationId,
    });
    await expectTenantIsolation(app, {
      method: 'post',
      path: `/api/v1/payments/${paymentA.body.id}/refund`,
      actingUser: orgB,
      foreignOrganizationId: orgA.organizationId,
      body: { reason: 'Cross-tenant attempt' },
    });
    // Also verify org B's own context never sees org A's payment
    await request(app.getHttpServer())
      .get(`/api/v1/payments/${paymentA.body.id}`)
      .set('Authorization', `Bearer ${orgB.accessToken}`)
      .expect(404);
  });

  it('enforces Idempotency-Key and prevents concurrent overpayment via invoice row locking', async () => {
    const owner = await createOrganizationWithOwner(app);
    const invoice = await createSentInvoice(owner); // totalAmount = 10000

    // Same Idempotency-Key replayed -> returns exact same payment, no double charge
    const first = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', 'idem-e2e-001')
      .send({ invoiceId: invoice.id, amount: 3000, method: 'bank_transfer' })
      .expect(201);

    const replay = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', 'idem-e2e-001')
      .send({ invoiceId: invoice.id, amount: 3000, method: 'bank_transfer' })
      .expect(201);

    expect(replay.body.id).toBe(first.body.id);

    // Two concurrent payments of 5000 against remaining 7000 -> exactly one succeeds (201), one fails (400)
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceId: invoice.id, amount: 5000, method: 'card' }),
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceId: invoice.id, amount: 5000, method: 'card' }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([201, 400]);

    const summary = await request(app.getHttpServer())
      .get(`/api/v1/payments/invoice/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(summary.body.paidAmount).toBe(8000);
    expect(summary.body.remainingAmount).toBe(2000);
  });

  it('handles simultaneous same-key requests (same invoice and different invoices) and rejects conflicting payloads', async () => {
    const orgA = await createOrganizationWithOwner(app);
    const orgB = await createOrganizationWithOwner(app);
    const invoice1 = await createSentInvoice(orgA);
    const invoice2 = await createSentInvoice(orgA);
    const invoiceB = await createSentInvoice(orgB);

    // 1. Two simultaneous requests with same key and SAME invoice -> both 201, same payment ID
    const [same1, same2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('Idempotency-Key', 'idem-concurrent-same')
        .send({ invoiceId: invoice1.id, amount: 2500, method: 'bank_transfer' }),
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('Idempotency-Key', 'idem-concurrent-same')
        .send({ invoiceId: invoice1.id, amount: 2500, method: 'bank_transfer' }),
    ]);
    expect([same1.status, same2.status]).toEqual([201, 201]);
    expect(same1.body.id).toBe(same2.body.id);

    // 2. Reusing same key with different method or amount -> 400
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .set('Idempotency-Key', 'idem-concurrent-same')
      .send({ invoiceId: invoice1.id, amount: 2500, method: 'card' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .set('Idempotency-Key', 'idem-concurrent-same')
      .send({ invoiceId: invoice1.id, amount: 3000, method: 'bank_transfer' })
      .expect(400);

    // 3. Two simultaneous requests with same key across DIFFERENT invoices -> [201, 400], never 500
    const [diff1, diff2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('Idempotency-Key', 'idem-concurrent-diff')
        .send({ invoiceId: invoice1.id, amount: 1500, method: 'cash' }),
      request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('Idempotency-Key', 'idem-concurrent-diff')
        .send({ invoiceId: invoice2.id, amount: 1500, method: 'cash' }),
    ]);
    expect([diff1.status, diff2.status].sort()).toEqual([201, 400]);

    // 4. Organization-scoped: Org B can reuse the exact same key string independently
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${orgB.accessToken}`)
      .set('Idempotency-Key', 'idem-concurrent-same')
      .send({ invoiceId: invoiceB.id, amount: 2500, method: 'bank_transfer' })
      .expect(201);
  });

  it('prevents concurrent double-refunds via FOR UPDATE lock and writes exactly one refund audit log', async () => {
    const owner = await createOrganizationWithOwner(app);
    const invoice = await createSentInvoice(owner);

    const payment = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 10000, method: 'bank_transfer' })
      .expect(201);

    // Simultaneous refund attempts against the same payment
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/payments/${payment.body.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ reason: 'Concurrent refund A' }),
      request(app.getHttpServer())
        .post(`/api/v1/payments/${payment.body.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ reason: 'Concurrent refund B' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 400]);

    // Subsequent sequential refund is also rejected
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${payment.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Third attempt' })
      .expect(400);

    // Exactly one payment.refunded audit log entry exists
    const logs = await queryAuditLogs(app, {
      entityId: payment.body.id,
      organizationId: owner.organizationId,
      userId: owner.userId,
    });
    expect(logs.filter((l) => l.action === 'payment.refunded')).toHaveLength(1);
  });

  it('reconciles invoice status and balances across full/partial refunds and multiple payments', async () => {
    const owner = await createOrganizationWithOwner(app);
    const invoice = await createSentInvoice(owner); // totalAmount = 10000

    // Two payments settle the invoice completely: 4000 + 6000 = 10000 -> paid
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 4000, method: 'bank_transfer' })
      .expect(201);

    const p2 = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 6000, method: 'card' })
      .expect(201);

    // Payment against already PAID invoice is rejected
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 100, method: 'cash' })
      .expect(400);

    // Refund p2 (6000) -> invoice reopens from paid -> partially_paid (4000 paid, 6000 remaining)
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${p2.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Card chargeback' })
      .expect(201);

    const afterFirstRefund = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterFirstRefund.body.status).toBe('partially_paid');

    const summaryAfterFirstRefund = await request(app.getHttpServer())
      .get(`/api/v1/payments/invoice/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(summaryAfterFirstRefund.body.paidAmount).toBe(4000);
    expect(summaryAfterFirstRefund.body.remainingAmount).toBe(6000);

    // Refund p1 (4000) -> invoice reopens from partially_paid -> sent (0 paid, 10000 remaining)
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${p1.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Wire returned' })
      .expect(201);

    const afterSecondRefund = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterSecondRefund.body.status).toBe('sent');

    const summaryAfterSecondRefund = await request(app.getHttpServer())
      .get(`/api/v1/payments/invoice/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(summaryAfterSecondRefund.body.paidAmount).toBe(0);
    expect(summaryAfterSecondRefund.body.remainingAmount).toBe(10000);

    // Replacement payment can now settle the reopened invoice
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 10000, method: 'bank_transfer' })
      .expect(201);

    const afterReplacement = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterReplacement.body.status).toBe('paid');
  });

  it('rejects payments against VOID invoices and preserves VOID status when prior payment is refunded', async () => {
    const owner = await createOrganizationWithOwner(app);
    const invoice = await createSentInvoice(owner);

    const partial = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 3000, method: 'bank_transfer' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${invoice.id}/void`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    // New payment against VOID invoice rejected
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ invoiceId: invoice.id, amount: 1000, method: 'cash' })
      .expect(400);

    // Refunding the prior partial payment succeeds and keeps the invoice VOID
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${partial.body.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Voided invoice refund' })
      .expect(201);

    const voidedInvoice = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${invoice.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(voidedInvoice.body.status).toBe('void');
  });

  it('refuses a future paidAt (>5 min ahead) with 400 and accepts a past paidAt (R2)', async () => {
    const owner = await createOrganizationWithOwner(app);
    const invoice = await createSentInvoice(owner);

    const futurePaidAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const rejected = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: invoice.id,
        amount: 2000,
        method: 'bank_transfer',
        paidAt: futurePaidAt,
      })
      .expect(400);
    expect(rejected.body.message).toMatch(/future/i);

    const pastPaidAt = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const accepted = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: invoice.id,
        amount: 2000,
        method: 'bank_transfer',
        paidAt: pastPaidAt,
      })
      .expect(201);
    expect(accepted.body.amount).toBe(2000);
  });

  it('returns 400 (never 500) for an unparseable ISO week date in paidAt (T0)', async () => {
    const owner = await createOrganizationWithOwner(app);
    const invoice = await createSentInvoice(owner);

    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: invoice.id,
        amount: 1000,
        method: 'bank_transfer',
        paidAt: '2027-W10-1',
      })
      .expect(400);
  });
});
