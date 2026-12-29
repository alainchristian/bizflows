import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { EMAIL_PROVIDER } from '../src/common/email/email-provider.interface.js';
import { MemoryEmailProvider } from '../src/common/email/memory-email.provider.js';
import { expectTenantIsolation } from './utils/expect-tenant-isolation.js';
import {
  createCatalogItem,
  createCustomer,
  createTaxRule,
} from './utils/sales-fixtures.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
  TenantFixture,
} from './utils/tenant-fixtures.js';

describe('Sales: Quotations (e2e)', () => {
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
    await app.init();
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Create with line items and tax', () => {
    it('creates a quotation, snapshotting catalog price and tax rule onto each line item', async () => {
      const owner = await createOrganizationWithOwner(app);
      const taxRule = await createTaxRule(app, owner, { rateBasisPoints: 1000 });
      const catalogItem = await createCatalogItem(app, owner, { taxRuleId: taxRule.id });
      const customer = await createCustomer(app, owner);

      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 3 }],
        })
        .expect(201);

      expect(created.body).toMatchObject({
        status: 'draft',
        currencyCode: 'USD',
        subtotalAmount: 30000,
        taxTotalAmount: 3000,
        totalAmount: 33000,
      });
      expect(created.body.items).toHaveLength(1);
      expect(created.body.items[0]).toMatchObject({
        catalogItemId: catalogItem.id,
        quantity: 3,
        unitPriceAmount: 10000,
        taxRuleId: taxRule.id,
        taxRateBasisPoints: 1000,
        lineTaxAmount: 3000,
        lineTotalAmount: 33000,
      });
    });

    it('rejects a line item referencing a catalog item priced in a different currency', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner, { currencyCode: 'USD' });
      const customer = await createCustomer(app, owner);

      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'EUR',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(400);
    });
  });

  describe('Tax-rule edits never change an existing quotation (snapshot, not live join)', () => {
    it("changing the tax rule's rate after the fact leaves the quotation's stored tax amount unchanged", async () => {
      const owner = await createOrganizationWithOwner(app);
      const taxRule = await createTaxRule(app, owner, { rateBasisPoints: 1000 }); // 10%
      const catalogItem = await createCatalogItem(app, owner, { taxRuleId: taxRule.id });
      const customer = await createCustomer(app, owner);

      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      expect(created.body.taxTotalAmount).toBe(1000); // 10% of $100.00
      expect(created.body.items[0].lineTaxAmount).toBe(1000);

      // Now change the underlying tax rule's rate to 25%.
      await request(app.getHttpServer())
        .patch(`/api/v1/sales/tax-rules/${taxRule.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ rateBasisPoints: 2500 })
        .expect(200);

      const refetched = await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      expect(refetched.body.taxTotalAmount).toBe(1000);
      expect(refetched.body.totalAmount).toBe(created.body.totalAmount);
      expect(refetched.body.items[0].lineTaxAmount).toBe(1000);
      expect(refetched.body.items[0].taxRateBasisPoints).toBe(1000);
    });
  });

  describe('Status lifecycle', () => {
    it('rejects an invalid transition: accepting a draft directly', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/accept`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);
    });

    it('rejects accepting an already-rejected quotation', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/reject`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/accept`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);
    });

    it('full happy path: create -> send (PDF + email triggered) -> accept', async () => {
      const emailProvider = app.get<MemoryEmailProvider>(EMAIL_PROVIDER);
      const owner = await createOrganizationWithOwner(app);
      const taxRule = await createTaxRule(app, owner);
      const catalogItem = await createCatalogItem(app, owner, { taxRuleId: taxRule.id });
      const customer = await createCustomer(app, owner, { email: `send-flow-${randomUUID()}@example.com` });

      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 2 }],
        })
        .expect(201);

      const sentCountBefore = emailProvider.sentMessages.length;

      const sent = await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);
      expect(sent.body.status).toBe('sent');

      // The PDF was generated and "emailed" (memory driver) to the customer.
      expect(emailProvider.sentMessages).toHaveLength(sentCountBefore + 1);
      const message = emailProvider.sentMessages.at(-1)!;
      expect(message.to).toBe(customer.email);
      expect(message.attachments?.[0].contentType).toBe('application/pdf');
      expect(message.attachments?.[0].content.length).toBeGreaterThan(0);

      const pdfUrl = await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${created.body.id}/pdf`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(pdfUrl.body.url).toMatch(/^memory:\/\//);

      const accepted = await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/accept`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);
      expect(accepted.body.status).toBe('accepted');
    });
  });

  describe('Draft editing', () => {
    it('persists edits to a draft quotation (notes and line items)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner, { priceAmount: 5000 });
      const customer = await createCustomer(app, owner);

      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          notes: 'Initial notes',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      expect(created.body.totalAmount).toBe(5000);

      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/sales/quotations/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          notes: 'Updated draft notes',
          items: [{ catalogItemId: catalogItem.id, quantity: 3 }],
        })
        .expect(200);
      expect(updated.body.notes).toBe('Updated draft notes');
      expect(updated.body.totalAmount).toBe(15000);

      const fetched = await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(fetched.body.notes).toBe('Updated draft notes');
      expect(fetched.body.totalAmount).toBe(15000);
      expect(fetched.body.items).toHaveLength(1);
      expect(fetched.body.items[0].quantity).toBe(3);
    });

    it('rejects editing a quotation that has already been sent', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);
      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/send`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/api/v1/sales/quotations/${created.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ notes: 'too late' })
        .expect(400);
    });
  });

  describe('Permission enforcement', () => {
    it('lets a Member create and send quotations (unlike catalog/tax configuration)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const member = await inviteAndAcceptMember(app, owner, 'member');
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);

      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${member.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${created.body.id}/send`)
        .set('Authorization', `Bearer ${member.accessToken}`)
        .expect(201);
    });

    it('assigns distinct, gapless sequential quotation numbers under concurrent creation', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner);
      const customer = await createCustomer(app, owner);

      const responses = await Promise.all(
        Array.from({ length: 10 }, () =>
          request(app.getHttpServer())
            .post('/api/v1/sales/quotations')
            .set('Authorization', `Bearer ${owner.accessToken}`)
            .send({
              customerId: customer.id,
              currencyCode: 'USD',
              items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
            })
            .expect(201),
        ),
      );

      const numbers = responses.map((r) => r.body.number as number).sort((a, b) => a - b);
      expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    });

    it('does not advance or corrupt quotation sequence when quotation creation fails', async () => {
      const owner = await createOrganizationWithOwner(app);
      const catalogItem = await createCatalogItem(app, owner, { currencyCode: 'USD' });
      const customer = await createCustomer(app, owner);

      // Failed creation: currency mismatch (EUR vs USD catalog item)
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'EUR',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(400);

      // Subsequent valid creation still receives number 1 (no skipped or corrupted sequence)
      const created = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);
      expect(created.body.number).toBe(1);
    });
  });

  describe('Tenant isolation', () => {
    let orgA: TenantFixture;
    let orgB: TenantFixture;

    beforeAll(async () => {
      orgA = await createOrganizationWithOwner(app, { organizationName: 'Quotations Org A' });
      orgB = await createOrganizationWithOwner(app, { organizationName: 'Quotations Org B' });
    });

    it("refuses org A's owner access to org B's quotations via X-Organization-Id", async () => {
      await expectTenantIsolation(app, {
        method: 'get',
        path: '/api/v1/sales/quotations',
        actingUser: orgA,
        foreignOrganizationId: orgB.organizationId,
      });
    });

    it("a quotation belonging to org B is invisible to org A even without header spoofing (RLS, not just the guard)", async () => {
      const catalogItem = await createCatalogItem(app, orgB);
      const customer = await createCustomer(app, orgB);
      const quotation = await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(201);

      await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${quotation.body.id}`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(404);
    });

    it("refuses org A's owner from creating a quotation referencing org B's customer/catalog item", async () => {
      const catalogItem = await createCatalogItem(app, orgB);
      const customer = await createCustomer(app, orgB);

      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: catalogItem.id, quantity: 1 }],
        })
        .expect(404);
    });
  });
});
