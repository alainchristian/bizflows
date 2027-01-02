import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { PERMISSION_METADATA_KEY } from './../src/common/decorators/require-permission.decorator.js';
import { Permission } from './../src/common/permissions/permission.enum.js';
import * as rolePermissions from './../src/common/permissions/role-permissions.js';
import { PlatformDataSourceService } from './../src/platform/platform-data-source.service.js';
import { QuotationsController } from './../src/sales/quotations/quotations.controller.js';
import { createCatalogItem } from './utils/sales-fixtures.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
  type TenantFixture,
} from './utils/tenant-fixtures.js';

function getMigrationTestDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

function extractToken(url: string): string {
  const parts = url.split('/d/');
  expect(parts).toHaveLength(2);
  return parts[1];
}

describe('Unseen customer quotation answers on dashboard (INSTRUCTION-016)', () => {
  let app: INestApplication<App>;
  let platformDb: PlatformDataSourceService;
  let adminDb: DataSource;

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

    platformDb = app.get(PlatformDataSourceService);
    adminDb = new DataSource({
      type: 'postgres',
      url: getMigrationTestDatabaseUrl(),
      logging: false,
    });
    await adminDb.initialize();
  });

  afterAll(async () => {
    await adminDb.destroy();
    await app.close();
  });

  async function createCustomer(accessToken: string, name: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name, email: null })
      .expect(201);
    return res.body as { id: string; name: string };
  }

  async function createIssuedQuotation(
    org: TenantFixture,
    itemId: string,
    customerId: string,
  ): Promise<{ id: string; number: number }> {
    const draft = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId,
          currencyCode: 'USD',
          items: [{ catalogItemId: itemId, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string; number: number };

    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draft.id}/issue`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);

    return draft;
  }

  async function answerViaShareLink(
    org: TenantFixture,
    quotationId: string,
    action: 'accept' | 'decline',
    responderName: string,
    reason?: string,
  ) {
    const share = (
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${quotationId}/share-link`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201)
    ).body as { url: string };
    const token = extractToken(share.url);

    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${token}/${action}`)
      .send({ responderName, ...(reason ? { reason } : {}) })
      .expect(200);
  }

  it('lists only share-link answers newest first, excludes staff answers, marks one seen business-wide without altering other fields, and keeps first seen time/user on repeated & simultaneous calls', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Unseen Answers Co',
    });
    const teammate = await inviteAndAcceptMember(app, org, 'admin');
    const item = await createCatalogItem(app, org, { priceAmount: 25000, currencyCode: 'USD' });
    const customer = await createCustomer(org.accessToken, 'Alpha Customer');

    const q1 = await createIssuedQuotation(org, item.id, customer.id);
    const q2 = await createIssuedQuotation(org, item.id, customer.id);
    const qStaffAcc = await createIssuedQuotation(org, item.id, customer.id);
    const qStaffRej = await createIssuedQuotation(org, item.id, customer.id);

    // Link answers: Q1 accepted, then Q2 declined with reason
    await answerViaShareLink(org, q1.id, 'accept', 'Alice Link');
    await answerViaShareLink(org, q2.id, 'decline', 'Bob Link', 'Need lower price');

    // Staff answers: never listed as new
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${qStaffAcc.id}/accept`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${qStaffRej.id}/reject`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);

    expect(listRes.body.totalCount).toBe(2);
    expect(listRes.body.canMarkSeen).toBe(true);
    expect(listRes.body.items).toHaveLength(2);
    // Newest first: Q2 then Q1
    expect(listRes.body.items[0]).toMatchObject({
      quotationId: q2.id,
      quotationNumber: `Q-${String(q2.number).padStart(4, '0')}`,
      customerName: 'Alpha Customer',
      outcome: 'declined',
      responderName: 'Bob Link',
      reason: 'Need lower price',
      totalAmount: 25000,
      currencyCode: 'USD',
    });
    expect(listRes.body.items[1]).toMatchObject({
      quotationId: q1.id,
      quotationNumber: `Q-${String(q1.number).padStart(4, '0')}`,
      customerName: 'Alpha Customer',
      outcome: 'accepted',
      responderName: 'Alice Link',
      reason: null,
      totalAmount: 25000,
      currencyCode: 'USD',
    });

    // Capture Q1 snapshot before marking seen
    const q1Before = (
      await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${q1.id}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200)
    ).body as Record<string, unknown>;

    // Teammate marks Q1 seen
    const mark1 = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${q1.id}/mark-response-seen`)
      .set('Authorization', `Bearer ${teammate.accessToken}`)
      .expect(200);
    expect(mark1.body.quotationId).toBe(q1.id);
    expect(mark1.body.seenByUserId).toBe(teammate.userId);
    expect(mark1.body.seenAt).toBeTruthy();

    // Seen is business-wide: owner now sees only Q2
    const afterMark1 = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(afterMark1.body.totalCount).toBe(1);
    expect(afterMark1.body.items.map((i: { quotationId: string }) => i.quotationId)).toEqual([
      q2.id,
    ]);

    // Marking seen changes NOTHING else on the quotation
    const q1After = (
      await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${q1.id}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200)
    ).body as Record<string, unknown>;
    expect(q1After.status).toBe(q1Before.status);
    expect(q1After.responseSource).toBe(q1Before.responseSource);
    expect(q1After.responderName).toBe(q1Before.responderName);
    expect(q1After.responseReason).toBe(q1Before.responseReason);
    expect(q1After.respondedAt).toBe(q1Before.respondedAt);
    expect(q1After.responseSeenByUserId).toBe(teammate.userId);

    // Repeating mark-one by owner is harmless and keeps first seenAt & seenByUserId
    const repeatMark1 = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${q1.id}/mark-response-seen`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(repeatMark1.body.seenAt).toBe(mark1.body.seenAt);
    expect(repeatMark1.body.seenByUserId).toBe(teammate.userId);

    // Simultaneous mark-one on Q2 by owner + teammate -> both 200 with same first seenAt & seenByUserId
    const [simA, simB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${q2.id}/mark-response-seen`)
        .set('Authorization', `Bearer ${org.accessToken}`),
      request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${q2.id}/mark-response-seen`)
        .set('Authorization', `Bearer ${teammate.accessToken}`),
    ]);
    expect(simA.status).toBe(200);
    expect(simB.status).toBe(200);
    expect(simA.body.seenAt).toBe(simB.body.seenAt);
    expect(simA.body.seenByUserId).toBe(simB.body.seenByUserId);
  });

  it('marks all seen up to the newest shown while leaving an answer arriving in between as new, and repeats harmlessly', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Mark All Co',
    });
    const teammate = await inviteAndAcceptMember(app, org, 'admin');
    const item = await createCatalogItem(app, org, { priceAmount: 10000, currencyCode: 'USD' });
    const customer = await createCustomer(org.accessToken, 'Batch Client');

    const q1 = await createIssuedQuotation(org, item.id, customer.id);
    const q2 = await createIssuedQuotation(org, item.id, customer.id);
    const q3 = await createIssuedQuotation(org, item.id, customer.id);

    await answerViaShareLink(org, q1.id, 'accept', 'First Responder');
    await answerViaShareLink(org, q2.id, 'accept', 'Second Responder');

    // User loads unseen answers: newest shown is Q2
    const beforeBatch = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(beforeBatch.body.items[0].quotationId).toBe(q2.id);

    // Q3 arrives in between before user clicks "Mark all as seen"
    await answerViaShareLink(org, q3.id, 'decline', 'Third Responder', 'Arrived later');

    // Mark all seen up to Q2
    const markAllRes = await request(app.getHttpServer())
      .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({ upToQuotationId: q2.id })
      .expect(200);
    expect(markAllRes.body.markedCount).toBe(2);

    // Q3 stays new!
    const afterBatch = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(afterBatch.body.totalCount).toBe(1);
    expect(afterBatch.body.items.map((i: { quotationId: string }) => i.quotationId)).toEqual([
      q3.id,
    ]);

    // Capture Q1's first seenAt/seenByUserId
    const q1Detail = (
      await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${q1.id}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200)
    ).body as { responseSeenAt: string; responseSeenByUserId: string };
    expect(q1Detail.responseSeenByUserId).toBe(org.userId);

    // Repeating mark-all-seen by teammate is harmless and keeps owner's first seenAt/seenByUserId
    const repeatAll = await request(app.getHttpServer())
      .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
      .set('Authorization', `Bearer ${teammate.accessToken}`)
      .send({ upToQuotationId: q2.id })
      .expect(200);
    expect(repeatAll.body.markedCount).toBe(0);

    const q1DetailAfter = (
      await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${q1.id}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200)
    ).body as { responseSeenAt: string; responseSeenByUserId: string };
    expect(q1DetailAfter.responseSeenAt).toBe(q1Detail.responseSeenAt);
    expect(q1DetailAfter.responseSeenByUserId).toBe(org.userId);
  });

  it('enforces 404 across businesses, 409 for unanswered/staff quotations, permissions (403), and read-only/suspended rules', async () => {
    const orgA = await createOrganizationWithOwner(app, { organizationName: 'Guard Seen A' });
    const orgB = await createOrganizationWithOwner(app, { organizationName: 'Guard Seen B' });
    const memberA = await inviteAndAcceptMember(app, orgA, 'member');
    const item = await createCatalogItem(app, orgA, { priceAmount: 12000, currencyCode: 'USD' });
    const customer = await createCustomer(orgA.accessToken, 'Guarded Customer');

    // Draft, unanswered sent, staff-answered, and link-answered quotations
    const draftQ = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };
    const sentQ = await createIssuedQuotation(orgA, item.id, customer.id);
    const staffQ = await createIssuedQuotation(orgA, item.id, customer.id);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${staffQ.id}/accept`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(201);
    const linkQ = await createIssuedQuotation(orgA, item.id, customer.id);
    await answerViaShareLink(orgA, linkQ.id, 'accept', 'Real Link User');

    // 1. 409 for draft, unanswered sent, and staff-answered quotations
    for (const badId of [draftQ.id, sentQ.id, staffQ.id]) {
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${badId}/mark-response-seen`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(409);
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .send({ upToQuotationId: badId })
        .expect(409);
    }

    // 2. 404 across businesses (Org B cannot mark Org A's quotation seen)
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${linkQ.id}/mark-response-seen`)
      .set('Authorization', `Bearer ${orgB.accessToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
      .set('Authorization', `Bearer ${orgB.accessToken}`)
      .send({ upToQuotationId: linkQ.id })
      .expect(404);

    // 3. Permissions metadata + 403 when caller lacks sales.quotations.manage (while still able to view)
    const reflector = new Reflector();
    expect(
      reflector.get(
        PERMISSION_METADATA_KEY,
        QuotationsController.prototype.listUnseenCustomerAnswers,
      ),
    ).toBe(Permission.SALES_QUOTATIONS_VIEW);
    expect(
      reflector.get(PERMISSION_METADATA_KEY, QuotationsController.prototype.markResponseSeen),
    ).toBe(Permission.SALES_QUOTATIONS_MANAGE);
    expect(
      reflector.get(PERMISSION_METADATA_KEY, QuotationsController.prototype.markAllResponsesSeen),
    ).toBe(Permission.SALES_QUOTATIONS_MANAGE);

    const origRoleHasPermission = rolePermissions.roleHasPermission;
    const permSpy = vi
      .spyOn(rolePermissions, 'roleHasPermission')
      .mockImplementation((role, perm) => {
        if (perm === Permission.SALES_QUOTATIONS_MANAGE) return false;
        return origRoleHasPermission(role, perm);
      });
    try {
      const viewOnly = await request(app.getHttpServer())
        .get('/api/v1/sales/quotations/unseen-answers')
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .expect(200);
      expect(viewOnly.body.canMarkSeen).toBe(false);
      expect(viewOnly.body.totalCount).toBe(1);

      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${linkQ.id}/mark-response-seen`)
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .send({ upToQuotationId: linkQ.id })
        .expect(403);
    } finally {
      permSpy.mockRestore();
    }

    // 4. Read-only (expired) business: listing works (200), marking fails (403 SUBSCRIPTION_REQUIRED)
    await adminDb.query(
      `UPDATE subscriptions
          SET trial_ends_at = now() - interval '2 days',
              paid_until = NULL,
              free_chosen_at = NULL,
              plan_code = 'free'
        WHERE organization_id = $1`,
      [orgA.organizationId],
    );
    const roList = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(200);
    expect(roList.body.totalCount).toBe(1);

    const roMarkOne = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${linkQ.id}/mark-response-seen`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(403);
    expect(roMarkOne.body.code).toBe('SUBSCRIPTION_REQUIRED');

    const roMarkAll = await request(app.getHttpServer())
      .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .send({ upToQuotationId: linkQ.id })
      .expect(403);
    expect(roMarkAll.body.code).toBe('SUBSCRIPTION_REQUIRED');

    // Restore active subscription, then suspend business
    await adminDb.query(
      `UPDATE subscriptions SET trial_ends_at = now() + interval '14 days' WHERE organization_id = $1`,
      [orgA.organizationId],
    );
    await platformDb.query(
      `INSERT INTO organization_status (organization_id, status, reason, changed_at)
       VALUES ($1, 'suspended', 'INSTRUCTION-016 check', now())
       ON CONFLICT (organization_id)
       DO UPDATE SET status = 'suspended', reason = EXCLUDED.reason, changed_at = now()`,
      [orgA.organizationId],
    );

    // 5. Suspended business: listing works (200), marking fails (403 ORGANIZATION_SUSPENDED)
    const suspList = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(200);
    expect(suspList.body.totalCount).toBe(1);

    const suspMarkOne = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${linkQ.id}/mark-response-seen`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(403);
    expect(suspMarkOne.body.code).toBe('ORGANIZATION_SUSPENDED');

    const suspMarkAll = await request(app.getHttpServer())
      .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .send({ upToQuotationId: linkQ.id })
      .expect(403);
    expect(suspMarkAll.body.code).toBe('ORGANIZATION_SUSPENDED');
  });

  it('caps listed rows at 20 while returning the full totalCount (>20) and marks all >20 seen via mark-all-seen', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Twenty Plus Co',
    });
    const customer = await createCustomer(org.accessToken, 'High Volume Client');

    const totalCreated = 23;
    for (let i = 1; i <= totalCreated; i += 1) {
      await adminDb.query(
        `INSERT INTO quotations
           (organization_id, number, customer_id, status, currency_code,
            subtotal_amount, tax_total_amount, total_amount,
            sent_at, responded_at, response_source, responder_name)
         VALUES
           ($1, $2, $3, 'accepted', 'USD', 5000, 0, 5000,
            now() - ($4 || ' minutes')::interval,
            now() - ($4 || ' seconds')::interval,
            'share_link', $5)`,
        [org.organizationId, i, customer.id, totalCreated - i + 1, `Responder ${i}`],
      );
    }

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);

    expect(listRes.body.totalCount).toBe(23);
    expect(listRes.body.items).toHaveLength(20);
    // Newest first: Responder 23 down to Responder 4
    expect(listRes.body.items[0].responderName).toBe('Responder 23');
    expect(listRes.body.items[19].responderName).toBe('Responder 4');

    const markAll = await request(app.getHttpServer())
      .post('/api/v1/sales/quotations/unseen-answers/mark-all-seen')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({ upToQuotationId: listRes.body.items[0].quotationId })
      .expect(200);
    expect(markAll.body.markedCount).toBe(23);

    const after = await request(app.getHttpServer())
      .get('/api/v1/sales/quotations/unseen-answers')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(after.body.totalCount).toBe(0);
    expect(after.body.items).toHaveLength(0);
  });
});
