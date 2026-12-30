import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { EMAIL_PROVIDER } from '../src/common/email/email-provider.interface.js';
import { MemoryEmailProvider } from '../src/common/email/memory-email.provider.js';
import { OverdueInvoicesService } from '../src/invoicing/jobs/overdue-invoices.service.js';
import { backdateColumn } from './utils/backdate-for-testing.js';
import { expectTenantIsolation } from './utils/expect-tenant-isolation.js';
import { queryAuditLogs } from './utils/query-audit-logs.js';
import {
  createAcceptedQuotation,
  createCatalogItem,
  createCustomer,
  createTaxRule,
} from './utils/sales-fixtures.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
  TenantFixture,
} from './utils/tenant-fixtures.js';

describe('Invoicing (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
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
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Create with line items and tax', () => {
    it('creates an invoice, snapshotting catalog price and tax rule onto each line item', async () => {
      const owner = await createOrganizationWithOwner(app);
      const taxRule = await createTaxRule(app, owner, { rateBasisPoints: 1000 });
      const catalogItem = await createCatalogItem(app, owner, { taxRuleId: taxRule.id });
      const customer = await createCustomer(app, owner);

      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 3 }],
        })
        .expect(201);

      expect(created.body).toMatchObject({
        status: 'draft',
        subtotalAmount: 30000,
        taxTotalAmount: 3000,
        totalAmount: 33000,
        numberPrefix: '',
        number: expect.any(Number),
      });
      expect(created.body.items[0]).toMatchObject({
        taxRuleId: taxRule.id,
        taxRateBasisPoints: 1000,
        lineTaxAmount: 3000,
      });
    });

    it('rejects a line item priced in a different currency', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner, { currencyCode: 'USD' });
      const customer = await createCustomer(app, owner);

      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'EUR',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(400);
    });
  });

  describe('Invoice numbering is concurrency-safe', () => {
    it('assigns distinct, gapless sequential numbers under genuinely concurrent creation', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);

      const ROUNDS = 15;
      // Same pattern as tenant-isolation.e2e-spec.ts's "Concurrent
      // requests" block: build every request promise up front with no
      // `await` between them, so they are genuinely in flight together
      // before any resolves, then `Promise.all` at the end.
      const inFlight = Array.from({ length: ROUNDS }, () =>
        request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .send({
            customerId: customer.id,
            currencyCode: 'USD',
            dueDate: '2026-12-01',
            items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
          }),
      );

      const responses = await Promise.all(inFlight);

      for (const response of responses) {
        expect(response.status).toBe(201);
      }
      const numbers = responses.map((r) => r.body.number as number).sort((a, b) => a - b);
      expect(new Set(numbers).size).toBe(ROUNDS); // no collisions
      expect(numbers).toEqual(Array.from({ length: ROUNDS }, (_, i) => i + 1)); // no gaps
    });
  });

  describe('Quotation -> invoice conversion', () => {
    it('copies the snapshotted quotation items without re-resolving catalog/tax', async () => {
      const owner = await createOrganizationWithOwner(app);
      const taxRule = await createTaxRule(app, owner, { rateBasisPoints: 1000 });
      const catalogItem = await createCatalogItem(app, owner, { taxRuleId: taxRule.id });
      const customer = await createCustomer(app, owner);
      const quotation = await createAcceptedQuotation(app, owner, {
        customerId: customer.id,
        catalogItemId: catalogItem.id,
        quantity: 2,
      });

      const invoice = await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/from-quotation/${quotation.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({})
        .expect(201);

      expect(invoice.body).toMatchObject({
        customerId: customer.id,
        quotationId: quotation.id,
        subtotalAmount: 20000,
        taxTotalAmount: 2000,
        totalAmount: 22000,
      });
      expect(invoice.body.items[0]).toMatchObject({ taxRateBasisPoints: 1000, lineTaxAmount: 2000 });
    });

    it('is idempotent: converting the same quotation twice returns the same invoice', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const quotation = await createAcceptedQuotation(app, owner, {
        customerId: customer.id,
        catalogItemId: catalogItem.id,
      });

      const first = await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/from-quotation/${quotation.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({})
        .expect(201);
      const second = await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/from-quotation/${quotation.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({})
        .expect(201);

      expect(second.body.id).toBe(first.body.id);

      const list = await request(app.getHttpServer())
        .get('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      const invoicesForThisQuotation = list.body.filter(
        (i: { quotationId: string | null }) => i.quotationId === quotation.id,
      );
      expect(invoicesForThisQuotation).toHaveLength(1);
    });

    it('rejects converting a quotation that is not accepted', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const draftQuotation = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/from-quotation/${draftQuotation.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({})
        .expect(400);
    });
  });

  describe('Status lifecycle', () => {
    it('sends a draft: PDF + email triggered, unchanged from the Step 8 pipeline', async () => {
      const emailProvider = app.get<MemoryEmailProvider>(EMAIL_PROVIDER);
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner, {
        email: `invoice-send-${randomUUID()}@example.com`,
      });
      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      const before = emailProvider.sentMessages.length;
      const sent = await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      expect(sent.body.status).toBe('sent');
      expect(emailProvider.sentMessages).toHaveLength(before + 1);
      const message = emailProvider.sentMessages.at(-1)!;
      expect(message.to).toBe(customer.email);
      expect(message.attachments?.[0].contentType).toBe('application/pdf');

      const pdfUrl = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${created.body.id}/pdf`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(pdfUrl.body.url).toMatch(/^memory:\/\//);

      // Real regression coverage for a bug the docker-compose browser
      // walkthrough caught: TypeORM's `Repository.merge` mutates its
      // target in place, so reading the "old" status off that same object
      // *after* the merge silently returns the *new* status. A mocked
      // unit test missed this (the mock didn't mutate in place); only a
      // real audit_logs row proves it's fixed.
      const auditLogs = await queryAuditLogs(app, {
        entityId: created.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });
      const sendEntry = auditLogs.find((entry) => entry.action === 'invoice.status_changed');
      expect(sendEntry?.old_value).toEqual({ status: 'draft' });
      expect(sendEntry?.new_value).toEqual({ status: 'sent' });
    });

    it('voids a sent invoice, and rejects editing it afterward', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      const voided = await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/void`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);
      expect(voided.body.status).toBe('void');

      const auditLogs = await queryAuditLogs(app, {
        entityId: created.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });
      const voidEntry = auditLogs.find((entry) => entry.new_value.status === 'void');
      expect(voidEntry?.old_value).toEqual({ status: 'sent' }); // not "void" -- see the send-flow test's comment

      // void is terminal
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/void`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);
    });
  });

  describe('Draft editing', () => {
    it('persists edits to a draft invoice, updates totals, and writes an invoice.updated audit log', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner, { priceAmount: 4000 });
      const customer = await createCustomer(app, owner);

      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          notes: 'Original invoice note',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      expect(created.body.totalAmount).toBe(4000);

      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/invoicing/invoices/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          dueDate: '2027-02-15',
          notes: 'Revised invoice note',
          items: [{ catalogItemId: catalogItem.id, quantity: 2 }],
        })
        .expect(200);
      expect(updated.body.totalAmount).toBe(8000);
      expect(updated.body.dueDate).toBe('2027-02-15');
      expect(updated.body.notes).toBe('Revised invoice note');

      const fetched = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(fetched.body.totalAmount).toBe(8000);
      expect(fetched.body.notes).toBe('Revised invoice note');

      const auditLogs = await queryAuditLogs(app, {
        entityId: created.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });
      expect(auditLogs.some((entry) => entry.action === 'invoice.updated')).toBe(true);
    });

    it('applies updated organization invoiceNumberPrefix to subsequent invoices without altering prior ones', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);

      const beforePrefix = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      expect(beforePrefix.body.numberPrefix).toBe('');

      await request(app.getHttpServer())
        .patch('/api/v1/organizations/current/settings')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceNumberPrefix: 'ACME-2026-' })
        .expect(200);

      const afterPrefix = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      expect(afterPrefix.body.numberPrefix).toBe('ACME-2026-');
      expect(afterPrefix.body.number).toBe(2);

      // Historical invoice keeps its original prefix snapshot
      const refetchedFirst = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${beforePrefix.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(refetchedFirst.body.numberPrefix).toBe('');
    });

    it('rejects editing a non-draft invoice', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/api/v1/invoicing/invoices/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ notes: 'too late' })
        .expect(400);
    });
  });

  describe('Credit notes', () => {
    async function createSentInvoice(owner: TenantFixture, dueDate = '2027-12-01') {
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate,
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);
      return created.body as { id: string; totalAmount: number };
    }

    it('creates a credit note against the invoice without altering it', async () => {
      const owner = await createOrganizationWithOwner(app);
      const invoice = await createSentInvoice(owner);

      const creditNote = await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${invoice.id}/credit-notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ amount: 2000, reason: 'Billing correction' })
        .expect(201);

      expect(creditNote.body).toMatchObject({ invoiceId: invoice.id, amount: 2000 });

      const invoiceAfter = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(invoiceAfter.body.totalAmount).toBe(invoice.totalAmount); // unaltered
    });

    it('rejects a credit note amount exceeding the invoice total', async () => {
      const owner = await createOrganizationWithOwner(app);
      const invoice = await createSentInvoice(owner);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${invoice.id}/credit-notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ amount: invoice.totalAmount + 1, reason: 'Too much' })
        .expect(400);
    });

    it('full credit sets balanceDue to 0, marks invoice paid, and refuses payment and payment link (T1)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const invoice = await createSentInvoice(owner);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${invoice.id}/credit-notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ amount: invoice.totalAmount, reason: 'Full credit' })
        .expect(201);

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(detail.body).toMatchObject({
        status: 'paid',
        creditedAmount: invoice.totalAmount,
        paidAmount: 0,
        balanceDue: 0,
      });

      const list = await request(app.getHttpServer())
        .get('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(list.body[0]).toMatchObject({
        id: invoice.id,
        status: 'paid',
        creditedAmount: invoice.totalAmount,
        paidAmount: 0,
        balanceDue: 0,
      });

      const summary = await request(app.getHttpServer())
        .get(`/api/v1/payments/invoice/${invoice.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(summary.body).toMatchObject({
        creditedAmount: invoice.totalAmount,
        paidAmount: 0,
        remainingAmount: 0,
        balanceDue: 0,
      });

      // Payment and payment link must both be refused
      await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceId: invoice.id, amount: 100, method: 'cash' })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/v1/payments/invoice/${invoice.id}/link`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);
    });

    it('partial credit keeps status sent (not partially_paid), then payment of remainder marks paid (T1)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const invoice = await createSentInvoice(owner); // totalAmount = 10000

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${invoice.id}/credit-notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ amount: 3000, reason: 'Partial goodwill credit' })
        .expect(201);

      const afterCredit = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(afterCredit.body).toMatchObject({
        status: 'sent',
        creditedAmount: 3000,
        paidAmount: 0,
        balanceDue: 7000,
      });

      // Overpaying past balanceDue (7000) is refused
      await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceId: invoice.id, amount: 7001, method: 'bank_transfer' })
        .expect(400);

      // Paying exact remaining 7000 marks it paid
      await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceId: invoice.id, amount: 7000, method: 'bank_transfer' })
        .expect(201);

      const afterPay = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(afterPay.body).toMatchObject({
        status: 'paid',
        creditedAmount: 3000,
        paidAmount: 7000,
        balanceDue: 0,
      });
    });

    it('prevents two parallel credit notes from exceeding balanceDue (T1)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const invoice = await createSentInvoice(owner); // totalAmount = 10000

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${invoice.id}/credit-notes`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .send({ amount: 6000, reason: 'Concurrent credit A' }),
        request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${invoice.id}/credit-notes`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .send({ amount: 6000, reason: 'Concurrent credit B' }),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 400]);

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(detail.body).toMatchObject({
        creditedAmount: 6000,
        balanceDue: 4000,
      });
    });

    it('refuses credit notes on draft and void invoices (T1)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);

      const draft = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draft.body.id}/credit-notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ amount: 1000, reason: 'On draft' })
        .expect(400);

      const sentForVoid = await createSentInvoice(owner);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${sentForVoid.id}/void`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${sentForVoid.id}/credit-notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ amount: 1000, reason: 'On void' })
        .expect(400);
    });

    it('reconciles balance and status accurately when refunding a payment on a partly credited invoice (T1)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner, { priceAmount: 10000 });
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      // Credit 3000, pay 4000, pay 3000 -> paid (balanceDue 0)
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/credit-notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ amount: 3000, reason: 'Discount credit' })
        .expect(201);

      const pay1 = await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceId: created.body.id, amount: 4000, method: 'bank_transfer' })
        .expect(201);

      const pay2 = await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ invoiceId: created.body.id, amount: 3000, method: 'card' })
        .expect(201);

      // Refund pay2 (3000) -> credited=3000, paid=4000, balanceDue=3000 -> partially_paid
      await request(app.getHttpServer())
        .post(`/api/v1/payments/${pay2.body.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ reason: 'Card chargeback' })
        .expect(201);

      const afterFirstRefund = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(afterFirstRefund.body).toMatchObject({
        status: 'partially_paid',
        creditedAmount: 3000,
        paidAmount: 4000,
        balanceDue: 3000,
      });

      // Refund pay1 (4000) -> credited=3000, paid=0, balanceDue=7000 -> sent (credits alone != partially_paid)
      await request(app.getHttpServer())
        .post(`/api/v1/payments/${pay1.body.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ reason: 'Wire reversed' })
        .expect(201);

      const afterSecondRefund = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(afterSecondRefund.body).toMatchObject({
        status: 'sent',
        creditedAmount: 3000,
        paidAmount: 0,
        balanceDue: 7000,
      });
    });
  });

  describe('Permission enforcement', () => {
    it('lets a Member create/send invoices but denies voiding and issuing credit notes', async () => {
      const owner = await createOrganizationWithOwner(app);
      const member = await inviteAndAcceptMember(app, owner, 'member');
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);

      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${member.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${member.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/void`)
        .set('Authorization', `Bearer ${member.accessToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/credit-notes`)
        .set('Authorization', `Bearer ${member.accessToken}`)
        .send({ amount: 100, reason: 'x' })
        .expect(403);
    });
  });

  describe('Tenant isolation', () => {
    let orgA: TenantFixture;
    let orgB: TenantFixture;

    beforeAll(async () => {
      orgA = await createOrganizationWithOwner(app, { organizationName: 'Invoicing Org A' });
      orgB = await createOrganizationWithOwner(app, { organizationName: 'Invoicing Org B' });
    });

    it("refuses org A's owner access to org B's invoices via X-Organization-Id", async () => {
      await expectTenantIsolation(app, {
        method: 'get',
        path: '/api/v1/invoicing/invoices',
        actingUser: orgA,
        foreignOrganizationId: orgB.organizationId,
      });
    });

    it('an invoice belonging to org B is invisible to org A even without header spoofing (RLS)', async () => {
      const catalogItem = await createCatalogItem(app, orgB);
      const customer = await createCustomer(app, orgB);
      const invoice = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${invoice.body.id}`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(404);
    });
  });

  describe('Scheduled overdue-invoice check (idempotency and multi-worker safety)', () => {
    it('running the job twice in a row only transitions the invoice once', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      const now = new Date();
      const yesterdayUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1),
      )
        .toISOString()
        .slice(0, 10);
      await backdateColumn(app, {
        table: 'invoices',
        column: 'due_date',
        id: created.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
        value: yesterdayUtc,
      });

      const overdueInvoicesService = app.get(OverdueInvoicesService);

      const firstRun = await overdueInvoicesService.run();
      expect(firstRun.transitionedIds).toContain(created.body.id);

      const secondRun = await overdueInvoicesService.run();
      expect(secondRun.transitionedIds).not.toContain(created.body.id);

      const invoice = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(invoice.body.status).toBe('overdue');
    });

    it('is safe under concurrent execution (FOR UPDATE SKIP LOCKED): the invoice is transitioned exactly once', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-12-01',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      const now = new Date();
      const yesterdayUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1),
      )
        .toISOString()
        .slice(0, 10);
      await backdateColumn(app, {
        table: 'invoices',
        column: 'due_date',
        id: created.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
        value: yesterdayUtc,
      });

      const overdueInvoicesService = app.get(OverdueInvoicesService);

      // Two genuinely concurrent "worker instances" both racing to process
      // the same eligible invoice -- neither `await`ed before the other
      // starts.
      const [resultA, resultB] = await Promise.all([
        overdueInvoicesService.run(),
        overdueInvoicesService.run(),
      ]);

      const totalHits =
        Number(resultA.transitionedIds.includes(created.body.id)) +
        Number(resultB.transitionedIds.includes(created.body.id));
      expect(totalHits).toBe(1);

      const invoice = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(invoice.body.status).toBe('overdue');
    });
  });
});
