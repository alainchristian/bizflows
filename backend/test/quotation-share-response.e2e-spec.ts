import { createHash, randomBytes } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { formatDateInTimezone } from './../src/common/intl/reference-data.js';
import { PlatformDataSourceService } from './../src/platform/platform-data-source.service.js';
import { createCatalogItem } from './utils/sales-fixtures.js';
import { createOrganizationWithOwner, type TenantFixture } from './utils/tenant-fixtures.js';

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

function assertPublicHeaders(res: request.Response) {
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers['referrer-policy']).toBe('no-referrer');
  expect(res.headers['x-robots-tag']).toBe('noindex');
}

describe('Customer accepts or declines a quotation from share link (INSTRUCTION-015)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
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

    dataSource = app.get(DataSource);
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

  async function createIssuedQuotationWithLink(
    org: TenantFixture,
    itemId: string,
    customerId: string,
    validUntil?: string,
  ) {
    const draft = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId,
          currencyCode: 'USD',
          ...(validUntil ? { validUntil } : {}),
          items: [{ catalogItemId: itemId, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draft.id}/issue`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);

    const share = (
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draft.id}/share-link`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201)
    ).body as { url: string };

    return { quotationId: draft.id, token: extractToken(share.url) };
  }

  async function queryAuditLogs(
    organizationId: string,
    userId: string,
    quotationId: string,
  ) {
    const qr = dataSource.createQueryRunner();
    await qr.connect();
    try {
      await qr.query("SELECT set_config('app.current_org_id', $1, false)", [organizationId]);
      await qr.query("SELECT set_config('app.current_user_id', $1, false)", [userId]);
      return (await qr.query(
        `SELECT action, actor_user_id, old_value, new_value
           FROM audit_logs
          WHERE entity_type = 'quotation' AND entity_id = $1
          ORDER BY created_at ASC`,
        [quotationId],
      )) as Array<{
        action: string;
        actor_user_id: string | null;
        old_value: Record<string, unknown> | null;
        new_value: Record<string, unknown> | null;
      }>;
    } finally {
      await qr.release();
    }
  }

  it('accepts & declines via share link, hides name/reason from public JSON, records staff & link attribution + audit without token, and converts accepted quotation to invoice once', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Quote Response Co',
    });
    const item = await createCatalogItem(app, org, { priceAmount: 30000, currencyCode: 'USD' });
    const customer = await createCustomer(org.accessToken, 'Responder Client');

    // 1. Customer accepts quotation via share link
    const q1 = await createIssuedQuotationWithLink(org, item.id, customer.id, '2029-12-31');

    const beforeAccept = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${q1.token}`)
      .expect(200);
    assertPublicHeaders(beforeAccept);
    expect(beforeAccept.body.canRespond).toBe(true);
    expect(beforeAccept.body.respondedAt).toBeNull();
    expect(beforeAccept.body.responseOutcome).toBeNull();

    const acceptRes = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${q1.token}/accept`)
      .send({ responderName: '  Alice Buyer  ' })
      .expect(200);
    assertPublicHeaders(acceptRes);
    expect(acceptRes.body).toMatchObject({
      documentType: 'quotation',
      status: 'accepted',
      canRespond: false,
      responseOutcome: 'accepted',
    });
    expect(acceptRes.body.respondedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect('responderName' in acceptRes.body).toBe(false);
    expect('responseReason' in acceptRes.body).toBe(false);
    expect('responseSource' in acceptRes.body).toBe(false);
    expect(JSON.stringify(acceptRes.body)).not.toContain('Alice Buyer');

    // Customer cannot reverse or re-answer (409)
    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${q1.token}/decline`)
      .send({ responderName: 'Alice Buyer', reason: 'Changed mind' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${q1.token}/accept`)
      .send({ responderName: 'Alice Buyer' })
      .expect(409);

    // Authenticated detail exposes full attribution
    const q1Detail = await request(app.getHttpServer())
      .get(`/api/v1/sales/quotations/${q1.quotationId}`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(q1Detail.body).toMatchObject({
      status: 'accepted',
      responseSource: 'share_link',
      responderName: 'Alice Buyer',
      responseReason: null,
    });
    expect(q1Detail.body.respondedAt).toBeTruthy();

    // Audit log has actorUserId: null, responderName, and NEVER the token
    const q1Audits = await queryAuditLogs(org.organizationId, org.userId, q1.quotationId);
    const acceptAudit = q1Audits.find((a) => a.action === 'quotation.accepted');
    expect(acceptAudit).toBeDefined();
    expect(acceptAudit?.actor_user_id).toBeNull();
    expect(acceptAudit?.new_value).toMatchObject({
      status: 'accepted',
      responseSource: 'share_link',
      responderName: 'Alice Buyer',
    });
    expect(JSON.stringify(q1Audits)).not.toContain(q1.token);

    // Accepted quotation converts to an invoice ONCE (idempotent — returns same invoice, never creates a second)
    const conv1 = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/from-quotation/${q1.quotationId}`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({})
      .expect(201);
    expect(conv1.body.quotationId).toBe(q1.quotationId);

    const conv2 = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/from-quotation/${q1.quotationId}`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({})
      .expect(201);
    expect(conv2.body.id).toBe(conv1.body.id);

    const allInvoices = (
      await request(app.getHttpServer())
        .get('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200)
    ).body as Array<{ id: string; quotationId: string | null }>;
    expect(allInvoices.filter((inv) => inv.quotationId === q1.quotationId)).toHaveLength(1);

    // 2. Customer declines quotation with reason
    const q2 = await createIssuedQuotationWithLink(org, item.id, customer.id);
    const declineRes = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${q2.token}/decline`)
      .send({ responderName: 'Bob Decliner', reason: '  Out of budget  ' })
      .expect(200);
    assertPublicHeaders(declineRes);
    expect(declineRes.body).toMatchObject({
      status: 'rejected',
      canRespond: false,
      responseOutcome: 'declined',
    });
    expect(JSON.stringify(declineRes.body)).not.toContain('Bob Decliner');
    expect(JSON.stringify(declineRes.body)).not.toContain('Out of budget');

    const q2Detail = await request(app.getHttpServer())
      .get(`/api/v1/sales/quotations/${q2.quotationId}`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(q2Detail.body).toMatchObject({
      status: 'rejected',
      responseSource: 'share_link',
      responderName: 'Bob Decliner',
      responseReason: 'Out of budget',
    });

    const q2Audits = await queryAuditLogs(org.organizationId, org.userId, q2.quotationId);
    const declineAudit = q2Audits.find((a) => a.action === 'quotation.rejected');
    expect(declineAudit?.actor_user_id).toBeNull();
    expect(declineAudit?.new_value).toMatchObject({
      status: 'rejected',
      responseSource: 'share_link',
      responderName: 'Bob Decliner',
      responseReason: 'Out of budget',
    });
    expect(JSON.stringify(q2Audits)).not.toContain(q2.token);

    // 3. Staff accept records responseSource = 'staff' and actorUserId
    const q3 = await createIssuedQuotationWithLink(org, item.id, customer.id);
    const staffAccept = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${q3.quotationId}/accept`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    expect(staffAccept.body).toMatchObject({
      status: 'accepted',
      responseSource: 'staff',
      responderName: null,
      responseReason: null,
    });
    const q3Audits = await queryAuditLogs(org.organizationId, org.userId, q3.quotationId);
    const staffAudit = q3Audits.find((a) => a.action === 'quotation.accepted');
    expect(staffAudit?.actor_user_id).toBe(org.userId);
    expect(staffAudit?.new_value).toMatchObject({ responseSource: 'staff' });
  });

  it('rejects missing, short, over-long, and control-character inputs with 400 (never 500)', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Validation Co',
    });
    const item = await createCatalogItem(app, org, { priceAmount: 10000, currencyCode: 'USD' });
    const customer = await createCustomer(org.accessToken, 'Val Client');
    const { token } = await createIssuedQuotationWithLink(org, item.id, customer.id);

    const badPayloads = [
      {},
      { responderName: '' },
      { responderName: '   ' },
      { responderName: 'A' },
      { responderName: 'x'.repeat(101) },
      { responderName: 'Alice\u0000Smith' },
      { responderName: 'Alice\nSmith' },
      { responderName: '\tAlice' },
      { responderName: 'Alice\x1b[31m' },
      // REVIEW-015 G1: invisible Unicode spaces, <2 letters/numbers, bidi controls, C1 controls
      { responderName: '\u00A0\u00A0\u00A0' },
      { responderName: '\u200B\u200B\u200B' },
      { responderName: '\u3000\u3000' },
      { responderName: '---' },
      { responderName: 'A\u00A0\u3000' },
      { responderName: 'Alice\u202E' },
      { responderName: 'Alice\u202A' },
      { responderName: 'Alice\u2066' },
      { responderName: 'Alice\u2069' },
      { responderName: 'Alice\u0080' },
      { responderName: 'Alice\u0085' },
      { responderName: 'Alice\u009F' },
      // REVIEW-015 G2: unpaired surrogates (must return 400, never 500)
      { responderName: 'ab\ud800' },
      { responderName: 'ab\udfff' },
    ];
    for (const payload of badPayloads) {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/public/documents/${token}/accept`)
        .send(payload)
        .expect(400);
      assertPublicHeaders(res);
    }

    const badDeclinePayloads = [
      { responderName: 'Valid Name', reason: 'r'.repeat(501) },
      { responderName: 'Valid Name', reason: 'Bad\u0000reason' },
      { responderName: 'Valid Name', reason: 'Line1\nLine2' },
      { responderName: 'Valid Name', reason: 'Bell\x07char' },
      // REVIEW-015 G1 & G2 in reason
      { responderName: 'Valid Name', reason: 'bidi\u202Etext' },
      { responderName: 'Valid Name', reason: 'bidi\u2066text' },
      { responderName: 'Valid Name', reason: 'c1\u0085text' },
      { responderName: 'Valid Name', reason: 'x\ud800' },
      { responderName: 'Valid Name', reason: 'x\udfff' },
    ];
    for (const payload of badDeclinePayloads) {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/public/documents/${token}/decline`)
        .send(payload)
        .expect(400);
      assertPublicHeaders(res);
    }

    // Quotation must still be 'sent' after all rejected inputs
    const stillSent = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${token}`)
      .expect(200);
    expect(stillSent.body.status).toBe('sent');
    expect(stillSent.body.canRespond).toBe(true);

    // REVIEW-015 G1: two-character non-Latin name is accepted (with surrounding Unicode spaces trimmed)
    const nonLatinRes = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${token}/accept`)
      .send({ responderName: '\u3000李明\u00A0' })
      .expect(200);
    expect(nonLatinRes.body.status).toBe('accepted');

    // REVIEW-015 G1: U+200C (ZWNJ) inside a name is preserved and accepted
    const zwnjQ = await createIssuedQuotationWithLink(org, item.id, customer.id);
    const zwnjRes = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${zwnjQ.token}/accept`)
      .send({ responderName: 'می\u200Cر' })
      .expect(200);
    expect(zwnjRes.body.status).toBe('accepted');
  });

  it('enforces 409 for draft, past validUntil, read-only org, and invoice tokens; accepts validUntil today in business timezone differing from UTC; returns identical 404 for suspended/unknown/switched-off', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Boundary Rules Co',
    });
    const item = await createCatalogItem(app, org, { priceAmount: 20000, currencyCode: 'USD' });
    const customer = await createCustomer(org.accessToken, 'Boundary Client');

    // 1. Invoice token refused with 409
    const draftInv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2029-01-01',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    const invShare = (
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/share-link`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201)
    ).body as { url: string };
    const invToken = extractToken(invShare.url);
    const invAccept = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${invToken}/accept`)
      .send({ responderName: 'Invoice Try' })
      .expect(409);
    assertPublicHeaders(invAccept);
    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${invToken}/decline`)
      .send({ responderName: 'Invoice Try' })
      .expect(409);

    // 2. Draft quotation with a share link -> 409
    const draftQuote = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };
    const draftToken = randomBytes(32).toString('base64url');
    const draftHash = createHash('sha256').update(draftToken, 'utf8').digest('hex');
    const insertedLink = (await adminDb.query(
      `INSERT INTO document_share_links (organization_id, document_type, document_id, token_hash, token, created_by_user_id)
       VALUES ($1, 'quotation', $2, $3, $4, $5)
       RETURNING id`,
      [org.organizationId, draftQuote.id, draftHash, draftToken, org.userId],
    )) as Array<{ id: string }>;
    await adminDb.query(
      `INSERT INTO document_share_link_lookups (share_link_id, token_hash, organization_id, document_type, document_id)
       VALUES ($1, $2, $3, 'quotation', $4)`,
      [insertedLink[0].id, draftHash, org.organizationId, draftQuote.id],
    );
    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${draftToken}/accept`)
      .send({ responderName: 'Draft Try' })
      .expect(409);

    // 3. Past validUntil -> 409 and stored status stays 'sent'
    const pastQ = await createIssuedQuotationWithLink(org, item.id, customer.id, '2020-01-01');
    const pastView = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${pastQ.token}`)
      .expect(200);
    expect(pastView.body.canRespond).toBe(false);
    expect(pastView.body.status).toBe('sent');

    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${pastQ.token}/accept`)
      .send({ responderName: 'Late Responder' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${pastQ.token}/decline`)
      .send({ responderName: 'Late Responder' })
      .expect(409);

    const pastDetail = await request(app.getHttpServer())
      .get(`/api/v1/sales/quotations/${pastQ.quotationId}`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(pastDetail.body.status).toBe('sent');

    // 4. validUntil === today in a business timezone whose date differs from UTC -> ACCEPTED (200)
    const [{ db_now: dbNowRaw }] = (await adminDb.query(
      `SELECT now() AS db_now`,
    )) as Array<{ db_now: Date | string }>;
    const dbNow = dbNowRaw instanceof Date ? dbNowRaw : new Date(dbNowRaw);
    const utcDate = formatDateInTimezone(dbNow, 'UTC');
    const kiritimatiDate = formatDateInTimezone(dbNow, 'Pacific/Kiritimati');
    const tzWithDifferentDate =
      kiritimatiDate !== utcDate ? 'Pacific/Kiritimati' : 'Pacific/Niue';
    const bizToday = formatDateInTimezone(dbNow, tzWithDifferentDate);
    expect(bizToday).not.toBe(utcDate);

    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({ timezone: tzWithDifferentDate })
      .expect(200);

    const todayQ = await createIssuedQuotationWithLink(org, item.id, customer.id, bizToday);
    const todayView = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${todayQ.token}`)
      .expect(200);
    expect(todayView.body.canRespond).toBe(true);

    const todayAccept = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${todayQ.token}/accept`)
      .send({ responderName: 'Timezone Responder' })
      .expect(200);
    expect(todayAccept.body.status).toBe('accepted');

    // 5. Read-only (expired) business -> viewing still 200 (canRespond: false), accept/decline 409
    const roQ = await createIssuedQuotationWithLink(org, item.id, customer.id, '2029-12-31');
    await adminDb.query(
      `UPDATE subscriptions
          SET trial_ends_at = now() - interval '2 days',
              paid_until = NULL,
              free_chosen_at = NULL,
              plan_code = 'free'
        WHERE organization_id = $1`,
      [org.organizationId],
    );
    const roView = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${roQ.token}`)
      .expect(200);
    expect(roView.body.canRespond).toBe(false);
    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${roQ.token}/accept`)
      .send({ responderName: 'Read Only Try' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${roQ.token}/decline`)
      .send({ responderName: 'Read Only Try' })
      .expect(409);

    // Restore active subscription
    await adminDb.query(
      `UPDATE subscriptions SET trial_ends_at = now() + interval '14 days' WHERE organization_id = $1`,
      [org.organizationId],
    );

    // 6. Suspended, unknown, malformed, and switched-off tokens all return identical 404
    const revokedQ = await createIssuedQuotationWithLink(org, item.id, customer.id);
    await request(app.getHttpServer())
      .delete(`/api/v1/sales/quotations/${revokedQ.quotationId}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);

    await platformDb.query(
      `INSERT INTO organization_status (organization_id, status, reason, changed_at)
       VALUES ($1, 'suspended', 'INSTRUCTION-015 check', now())
       ON CONFLICT (organization_id)
       DO UPDATE SET status = 'suspended', reason = EXCLUDED.reason, changed_at = now()`,
      [org.organizationId],
    );

    const unknownToken = randomBytes(32).toString('base64url');
    const malformedToken = 'bad-token';

    const rMalformed = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${malformedToken}/accept`)
      .send({ responderName: 'Test User' })
      .expect(404);
    const rUnknown = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${unknownToken}/accept`)
      .send({ responderName: 'Test User' })
      .expect(404);
    const rRevoked = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${revokedQ.token}/accept`)
      .send({ responderName: 'Test User' })
      .expect(404);
    const rSuspended = await request(app.getHttpServer())
      .post(`/api/v1/public/documents/${roQ.token}/accept`)
      .send({ responderName: 'Test User' })
      .expect(404);

    for (const r of [rMalformed, rUnknown, rRevoked, rSuspended]) {
      assertPublicHeaders(r);
      expect(r.body).toEqual(rMalformed.body);
    }
  });

  it('serializes simultaneous accept+accept, accept+decline, public vs staff, and public vs revoke across repeated rounds', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Concurrent Response Co',
    });
    const item = await createCatalogItem(app, org, { priceAmount: 15000, currencyCode: 'USD' });
    const customer = await createCustomer(org.accessToken, 'Race Client');

    const ROUNDS = 5;

    // 1. accept + accept
    for (let i = 0; i < ROUNDS; i += 1) {
      const q = await createIssuedQuotationWithLink(org, item.id, customer.id);
      const [a, b] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/public/documents/${q.token}/accept`)
          .send({ responderName: 'First User' }),
        request(app.getHttpServer())
          .post(`/api/v1/public/documents/${q.token}/accept`)
          .send({ responderName: 'Second User' }),
      ]);
      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
      const audits = await queryAuditLogs(org.organizationId, org.userId, q.quotationId);
      expect(audits.filter((e) => e.action === 'quotation.accepted')).toHaveLength(1);
    }

    // 2. accept + decline
    for (let i = 0; i < ROUNDS; i += 1) {
      const q = await createIssuedQuotationWithLink(org, item.id, customer.id);
      const [a, b] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/public/documents/${q.token}/accept`)
          .send({ responderName: 'Acceptor' }),
        request(app.getHttpServer())
          .post(`/api/v1/public/documents/${q.token}/decline`)
          .send({ responderName: 'Decliner', reason: 'Too expensive' }),
      ]);
      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
      const audits = await queryAuditLogs(org.organizationId, org.userId, q.quotationId);
      const answerAudits = audits.filter(
        (e) => e.action === 'quotation.accepted' || e.action === 'quotation.rejected',
      );
      expect(answerAudits).toHaveLength(1);
    }

    // 3. public accept vs staff reject
    for (let i = 0; i < ROUNDS; i += 1) {
      const q = await createIssuedQuotationWithLink(org, item.id, customer.id);
      const [pubRes, staffRes] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/public/documents/${q.token}/accept`)
          .send({ responderName: 'Customer' }),
        request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${q.quotationId}/reject`)
          .set('Authorization', `Bearer ${org.accessToken}`),
      ]);
      const pubWon = pubRes.status === 200;
      const staffWon = staffRes.status === 201;
      expect(pubWon !== staffWon).toBe(true);
      if (pubWon) {
        expect([400, 409]).toContain(staffRes.status);
      } else {
        expect(pubRes.status).toBe(409);
      }
      const audits = await queryAuditLogs(org.organizationId, org.userId, q.quotationId);
      const answerAudits = audits.filter(
        (e) => e.action === 'quotation.accepted' || e.action === 'quotation.rejected',
      );
      expect(answerAudits).toHaveLength(1);
    }

    // 4. public accept vs switching off the link
    for (let i = 0; i < ROUNDS; i += 1) {
      const q = await createIssuedQuotationWithLink(org, item.id, customer.id);
      const [pubRes, revokeRes] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/public/documents/${q.token}/accept`)
          .send({ responderName: 'Racing Customer' }),
        request(app.getHttpServer())
          .delete(`/api/v1/sales/quotations/${q.quotationId}/share-link`)
          .set('Authorization', `Bearer ${org.accessToken}`),
      ]);
      expect(revokeRes.status).toBe(200);
      expect([200, 404]).toContain(pubRes.status);

      // Once switching off has succeeded, NO subsequent answer through that link is accepted
      await request(app.getHttpServer())
        .post(`/api/v1/public/documents/${q.token}/accept`)
        .send({ responderName: 'After Revoke' })
        .expect(404);
      await request(app.getHttpServer())
        .post(`/api/v1/public/documents/${q.token}/decline`)
        .send({ responderName: 'After Revoke' })
        .expect(404);

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/sales/quotations/${q.quotationId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(200);
      if (pubRes.status === 404) {
        expect(detail.body.status).toBe('sent');
      } else {
        expect(detail.body.status).toBe('accepted');
      }
    }
  });

  it('rate limits public accept/decline endpoints with PUBLIC_SHARE_THROTTLE_LIMIT (429)', async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getOptionsToken())
      .useValue({
        throttlers: [
          { name: 'auth', ttl: 60_000, limit: 100 },
          { name: 'refresh', ttl: 60_000, limit: 100 },
          { name: 'publicShare', ttl: 60_000, limit: 3 },
        ],
      })
      .compile();

    const throttledApp = moduleFixture.createNestApplication();
    throttledApp.setGlobalPrefix('api/v1');
    throttledApp.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await throttledApp.init();

    try {
      const dummyToken = randomBytes(32).toString('base64url');
      for (let i = 0; i < 3; i += 1) {
        const res = await request(throttledApp.getHttpServer())
          .post(`/api/v1/public/documents/${dummyToken}/accept`)
          .send({ responderName: 'Rate Test' })
          .expect(404);
        assertPublicHeaders(res);
      }
      const limitedAccept = await request(throttledApp.getHttpServer())
        .post(`/api/v1/public/documents/${dummyToken}/accept`)
        .send({ responderName: 'Rate Test' })
        .expect(429);
      assertPublicHeaders(limitedAccept);

      for (let i = 0; i < 3; i += 1) {
        const res = await request(throttledApp.getHttpServer())
          .post(`/api/v1/public/documents/${dummyToken}/decline`)
          .send({ responderName: 'Rate Test' })
          .expect(404);
        assertPublicHeaders(res);
      }
      const limitedDecline = await request(throttledApp.getHttpServer())
        .post(`/api/v1/public/documents/${dummyToken}/decline`)
        .send({ responderName: 'Rate Test' })
        .expect(429);
      assertPublicHeaders(limitedDecline);
    } finally {
      await throttledApp.close();
    }
  });
});
