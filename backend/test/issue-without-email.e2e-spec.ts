import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { PERMISSION_METADATA_KEY } from './../src/common/decorators/require-permission.decorator.js';
import { EMAIL_PROVIDER } from './../src/common/email/email-provider.interface.js';
import { MemoryEmailProvider } from './../src/common/email/memory-email.provider.js';
import { formatDateInTimezone } from './../src/common/intl/reference-data.js';
import { PdfService } from './../src/common/pdf/pdf.service.js';
import { Permission } from './../src/common/permissions/permission.enum.js';
import { MemoryStorageProvider } from './../src/common/storage/memory-storage.provider.js';
import { STORAGE_PROVIDER } from './../src/common/storage/storage-provider.interface.js';
import { InvoicesController } from './../src/invoicing/invoices.controller.js';
import { PlatformDataSourceService } from './../src/platform/platform-data-source.service.js';
import { QuotationsController } from './../src/sales/quotations/quotations.controller.js';
import { createCatalogItem } from './utils/sales-fixtures.js';
import { createOrganizationWithOwner } from './utils/tenant-fixtures.js';

describe('Issue a quotation or invoice without e-mail (INSTRUCTION-013)', () => {
  let app: INestApplication<App>;
  let emailProvider: MemoryEmailProvider;
  let storageProvider: MemoryStorageProvider;
  let pdfService: PdfService;
  let dataSource: DataSource;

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

    emailProvider = app.get<MemoryEmailProvider>(EMAIL_PROVIDER);
    storageProvider = app.get<MemoryStorageProvider>(STORAGE_PROVIDER);
    pdfService = app.get(PdfService);
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    emailProvider.sentMessages.length = 0;
  });

  async function queryAuditLogs(
    organizationId: string,
    userId: string,
    entityType: 'invoice' | 'quotation',
    entityId: string,
  ) {
    const qr = dataSource.createQueryRunner();
    await qr.connect();
    try {
      await qr.query("SELECT set_config('app.current_org_id', $1, false)", [organizationId]);
      await qr.query("SELECT set_config('app.current_user_id', $1, false)", [userId]);
      return (await qr.query(
        `SELECT action, actor_user_id, old_value, new_value
           FROM audit_logs
          WHERE entity_type = $1 AND entity_id = $2
          ORDER BY created_at ASC`,
        [entityType, entityId],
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

  async function createCustomerDirect(
    accessToken: string,
    input: { name: string; email?: string | null; phone?: string | null },
  ) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(input)
      .expect(201);
    return res.body as { id: string; name: string; email: string | null };
  }

  it('issues invoice and quotation without email, stores PDF, writes audit logs, then emails & re-emails byte-identical stored PDF', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'No-Email Issue Co',
    });
    const item = await createCatalogItem(app, org, { priceAmount: 25000, currencyCode: 'USD' });
    const customer = await createCustomerDirect(org.accessToken, {
      name: 'Walk-in Client',
      email: null,
    });

    // 1. Create draft invoice & draft quotation for customer with NO email
    const draftInv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-06-30',
          items: [{ catalogItemId: item.id, quantity: 2 }],
        })
        .expect(201)
    ).body as { id: string };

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

    // Sending without email is refused and leaves both as draft
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);

    // 2. Issue both without email -> status='sent', sentAt set, emailedAt=null, PDF stored, 0 emails sent
    emailProvider.sentMessages.length = 0;
    const issuedInv = (
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201)
    ).body as {
      id: string;
      status: string;
      sentAt: string | null;
      emailedAt: string | null;
      pdfStorageKey: string | null;
    };
    expect(issuedInv.status).toBe('sent');
    expect(issuedInv.sentAt).not.toBeNull();
    expect(issuedInv.emailedAt).toBeNull();
    expect(issuedInv.pdfStorageKey).toBeTruthy();

    const issuedQuote = (
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201)
    ).body as {
      id: string;
      status: string;
      sentAt: string | null;
      emailedAt: string | null;
      pdfStorageKey: string | null;
    };
    expect(issuedQuote.status).toBe('sent');
    expect(issuedQuote.sentAt).not.toBeNull();
    expect(issuedQuote.emailedAt).toBeNull();
    expect(issuedQuote.pdfStorageKey).toBeTruthy();
    expect(emailProvider.sentMessages).toHaveLength(0);

    const storedInvPdf = Buffer.from(await storageProvider.download(issuedInv.pdfStorageKey!));
    const storedQuotePdf = Buffer.from(await storageProvider.download(issuedQuote.pdfStorageKey!));
    expect(storedInvPdf.length).toBeGreaterThan(100);
    expect(storedQuotePdf.length).toBeGreaterThan(100);

    // Issuing again is refused
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);

    // 3. Add email to customer, then email & re-email both -> attaches BYTE-IDENTICAL stored PDF
    await request(app.getHttpServer())
      .patch(`/api/v1/crm/customers/${customer.id}`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({ email: 'client@walkin.test' })
      .expect(200);

    const generateSpy = vi.spyOn(pdfService, 'generate');
    try {
      const emailedInv1 = (
        await request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(201)
      ).body as { sentAt: string; emailedAt: string | null };
      expect(emailedInv1.sentAt).toBe(issuedInv.sentAt);
      expect(emailedInv1.emailedAt).not.toBeNull();

      const emailedInv2 = (
        await request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(201)
      ).body as { sentAt: string; emailedAt: string | null };
      expect(emailedInv2.sentAt).toBe(issuedInv.sentAt);
      expect(new Date(emailedInv2.emailedAt!).getTime()).toBeGreaterThanOrEqual(
        new Date(emailedInv1.emailedAt!).getTime(),
      );

      const emailedQuote1 = (
        await request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(201)
      ).body as { sentAt: string; emailedAt: string | null };
      expect(emailedQuote1.sentAt).toBe(issuedQuote.sentAt);
      expect(emailedQuote1.emailedAt).not.toBeNull();

      const emailedQuote2 = (
        await request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(201)
      ).body as { sentAt: string; emailedAt: string | null };
      expect(emailedQuote2.sentAt).toBe(issuedQuote.sentAt);
      expect(new Date(emailedQuote2.emailedAt!).getTime()).toBeGreaterThanOrEqual(
        new Date(emailedQuote1.emailedAt!).getTime(),
      );

      // Re-sending never generated a new PDF
      expect(generateSpy).not.toHaveBeenCalled();

      // Every attached PDF is byte-identical to the stored PDF
      expect(emailProvider.sentMessages).toHaveLength(4);
      expect(emailProvider.sentMessages[0].attachments![0].content.equals(storedInvPdf)).toBe(true);
      expect(emailProvider.sentMessages[1].attachments![0].content.equals(storedInvPdf)).toBe(true);
      expect(emailProvider.sentMessages[2].attachments![0].content.equals(storedQuotePdf)).toBe(
        true,
      );
      expect(emailProvider.sentMessages[3].attachments![0].content.equals(storedQuotePdf)).toBe(
        true,
      );
    } finally {
      generateSpy.mockRestore();
    }

    // 4. Audit logs record issuing + every email for BOTH invoice and quotation
    const invLogs = await queryAuditLogs(org.organizationId, org.userId, 'invoice', draftInv.id);
    expect(invLogs.map((l) => l.action)).toEqual([
      'invoice.issued',
      'invoice.emailed',
      'invoice.emailed',
    ]);
    const quoteLogs = await queryAuditLogs(
      org.organizationId,
      org.userId,
      'quotation',
      draftQuote.id,
    );
    expect(quoteLogs.map((l) => l.action)).toEqual([
      'quotation.issued',
      'quotation.emailed',
      'quotation.emailed',
    ]);

    // 5. Void invoice and accepted quotation cannot be emailed
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/void`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/accept`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(400);
  });

  it('prints the day of issue in the business time zone on the PDF, not the draft creation date', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'TZ Issue Date Co',
    });
    // Set business timezone to Pacific/Honolulu (UTC-10)
    await request(app.getHttpServer())
      .patch('/api/v1/organizations/current/settings')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({ timezone: 'Pacific/Honolulu' })
      .expect(200);

    const item = await createCatalogItem(app, org, { priceAmount: 10000, currencyCode: 'USD' });
    const customer = await createCustomerDirect(org.accessToken, {
      name: 'TZ Client',
      email: null,
    });

    const draftInv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-06-30',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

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

    // Backdate created_at to 2020-01-15 so any fallback to createdAt is immediately caught
    const qr = dataSource.createQueryRunner();
    await qr.connect();
    try {
      await qr.query("SELECT set_config('app.current_org_id', $1, false)", [org.organizationId]);
      await qr.query(`UPDATE "invoices" SET "created_at" = '2020-01-15T00:00:00Z' WHERE "id" = $1`, [
        draftInv.id,
      ]);
      await qr.query(
        `UPDATE "quotations" SET "created_at" = '2020-01-15T00:00:00Z' WHERE "id" = $1`,
        [draftQuote.id],
      );
    } finally {
      await qr.release();
    }

    const expectedTodayInTz = formatDateInTimezone(new Date(), 'Pacific/Honolulu');
    const capturedDefs: unknown[] = [];
    const origGenerate = pdfService.generate.bind(pdfService);
    const generateSpy = vi.spyOn(pdfService, 'generate').mockImplementation(async (docDef) => {
      capturedDefs.push(docDef);
      return origGenerate(docDef);
    });

    try {
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);
    } finally {
      generateSpy.mockRestore();
    }

    expect(capturedDefs).toHaveLength(2);
    const invJson = JSON.stringify(capturedDefs[0]);
    const quoteJson = JSON.stringify(capturedDefs[1]);
    expect(invJson).toContain(expectedTodayInTz);
    expect(invJson).not.toContain('2020-01-15');
    expect(quoteJson).toContain(expectedTodayInTz);
    expect(quoteJson).not.toContain('2020-01-15');
  });

  it('enforces tenant isolation (404), permission guard (403), suspension (403), and failing mail rollback', async () => {
    const org = await createOrganizationWithOwner(app, { organizationName: 'Guard Org A' });
    const otherOrg = await createOrganizationWithOwner(app, { organizationName: 'Guard Org B' });
    const item = await createCatalogItem(app, org, { priceAmount: 10000, currencyCode: 'USD' });
    const customer = await createCustomerDirect(org.accessToken, {
      name: 'Guarded Client',
      email: 'guard@client.test',
    });

    const draftInv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-06-30',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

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

    // 1. Foreign business -> 404
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
      .set('Authorization', `Bearer ${otherOrg.accessToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
      .set('Authorization', `Bearer ${otherOrg.accessToken}`)
      .expect(404);

    // 2. Permission guard metadata + 403 when caller lacks the permission (or is not a member)
    const reflector = new Reflector();
    expect(reflector.get(PERMISSION_METADATA_KEY, InvoicesController.prototype.issue)).toBe(
      Permission.INVOICING_INVOICES_SEND,
    );
    expect(reflector.get(PERMISSION_METADATA_KEY, QuotationsController.prototype.issue)).toBe(
      Permission.SALES_QUOTATIONS_SEND,
    );
    // Foreign user spoofing org's X-Organization-Id has no membership/permission -> 403
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
      .set('Authorization', `Bearer ${otherOrg.accessToken}`)
      .set('X-Organization-Id', org.organizationId)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
      .set('Authorization', `Bearer ${otherOrg.accessToken}`)
      .set('X-Organization-Id', org.organizationId)
      .expect(403);

    // 3. Failing mail server leaves draft as draft and issued document unchanged
    const failSpy = vi
      .spyOn(emailProvider, 'send')
      .mockRejectedValue(new Error('SMTP connection refused'));
    try {
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(500);
      const invAfterFail = (
        await request(app.getHttpServer())
          .get(`/api/v1/invoicing/invoices/${draftInv.id}`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(200)
      ).body as { status: string; sentAt: string | null; emailedAt: string | null; pdfStorageKey: string | null };
      expect(invAfterFail).toMatchObject({
        status: 'draft',
        sentAt: null,
        emailedAt: null,
        pdfStorageKey: null,
      });

      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(500);
      const quoteAfterFail = (
        await request(app.getHttpServer())
          .get(`/api/v1/sales/quotations/${draftQuote.id}`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(200)
      ).body as { status: string; sentAt: string | null; emailedAt: string | null; pdfStorageKey: string | null };
      expect(quoteAfterFail).toMatchObject({
        status: 'draft',
        sentAt: null,
        emailedAt: null,
        pdfStorageKey: null,
      });

      // Now issue both without email, then fail mailing -> status stays 'sent', emailedAt stays null
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(500);
      const issuedInvAfterFail = (
        await request(app.getHttpServer())
          .get(`/api/v1/invoicing/invoices/${draftInv.id}`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(200)
      ).body as { status: string; emailedAt: string | null };
      expect(issuedInvAfterFail.status).toBe('sent');
      expect(issuedInvAfterFail.emailedAt).toBeNull();

      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(500);
      const issuedQuoteAfterFail = (
        await request(app.getHttpServer())
          .get(`/api/v1/sales/quotations/${draftQuote.id}`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(200)
      ).body as { status: string; emailedAt: string | null };
      expect(issuedQuoteAfterFail.status).toBe('sent');
      expect(issuedQuoteAfterFail.emailedAt).toBeNull();
    } finally {
      failSpy.mockRestore();
    }

    // 4. Suspended business -> 403 ORGANIZATION_SUSPENDED
    const platformDb = app.get(PlatformDataSourceService);
    await platformDb.query(
      `INSERT INTO organization_status (organization_id, status, reason, changed_at)
       VALUES ($1, 'suspended', 'INSTRUCTION-013 suspension check', now())
       ON CONFLICT (organization_id)
       DO UPDATE SET status = 'suspended', reason = EXCLUDED.reason, changed_at = now()`,
      [org.organizationId],
    );
    const suspInvIssue = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(403);
    expect(suspInvIssue.body.code).toBe('ORGANIZATION_SUSPENDED');

    const suspQuoteIssue = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(403);
    expect(suspQuoteIssue.body.code).toBe('ORGANIZATION_SUSPENDED');
  });

  it('serializes simultaneous issue+send, send+send, and issue+edit across 10 rounds each for invoices and quotations', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Concurrency Lock Co',
    });
    const itemA = await createCatalogItem(app, org, {
      priceAmount: 10000,
      currencyCode: 'USD',
    });
    const itemB = await createCatalogItem(app, org, {
      priceAmount: 35000,
      currencyCode: 'USD',
    });
    const customer = await createCustomerDirect(org.accessToken, {
      name: 'Concurrent Client',
      email: 'concurrent@client.test',
    });

    const ROUNDS = 10;

    // 1. send + send on draft invoices and quotations -> NEVER 2 emails for one draft
    for (let i = 0; i < ROUNDS; i++) {
      emailProvider.sentMessages.length = 0;
      const inv = (
        await request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .send({
            customerId: customer.id,
            currencyCode: 'USD',
            dueDate: '2027-06-30',
            items: [{ catalogItemId: itemA.id, quantity: 1 }],
          })
          .expect(201)
      ).body as { id: string };

      const [r1, r2] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`),
        request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`),
      ]);
      expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([201, 409]);
      expect(emailProvider.sentMessages).toHaveLength(1);

      emailProvider.sentMessages.length = 0;
      const quote = (
        await request(app.getHttpServer())
          .post('/api/v1/sales/quotations')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .send({
            customerId: customer.id,
            currencyCode: 'USD',
            items: [{ catalogItemId: itemA.id, quantity: 1 }],
          })
          .expect(201)
      ).body as { id: string };

      const [q1, q2] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${quote.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`),
        request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${quote.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`),
      ]);
      expect([q1.status, q2.status].sort((a, b) => a - b)).toEqual([201, 409]);
      expect(emailProvider.sentMessages).toHaveLength(1);
    }

    // 2. issue + send on draft invoices and quotations -> exactly 1 email, byte-identical PDF
    for (let i = 0; i < ROUNDS; i++) {
      emailProvider.sentMessages.length = 0;
      const inv = (
        await request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .send({
            customerId: customer.id,
            currencyCode: 'USD',
            dueDate: '2027-06-30',
            items: [{ catalogItemId: itemA.id, quantity: 1 }],
          })
          .expect(201)
      ).body as { id: string };

      const [issueRes, sendRes] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${inv.id}/issue`)
          .set('Authorization', `Bearer ${org.accessToken}`),
        request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`),
      ]);
      expect(sendRes.status).toBe(201);
      expect([201, 400]).toContain(issueRes.status);
      expect(emailProvider.sentMessages).toHaveLength(1);
      const storedPdf = await storageProvider.download(sendRes.body.pdfStorageKey as string);
      expect(emailProvider.sentMessages[0].attachments![0].content.equals(storedPdf)).toBe(true);

      emailProvider.sentMessages.length = 0;
      const quote = (
        await request(app.getHttpServer())
          .post('/api/v1/sales/quotations')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .send({
            customerId: customer.id,
            currencyCode: 'USD',
            items: [{ catalogItemId: itemA.id, quantity: 1 }],
          })
          .expect(201)
      ).body as { id: string };

      const [qIssueRes, qSendRes] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${quote.id}/issue`)
          .set('Authorization', `Bearer ${org.accessToken}`),
        request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${quote.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`),
      ]);
      expect(qSendRes.status).toBe(201);
      expect([201, 400]).toContain(qIssueRes.status);
      expect(emailProvider.sentMessages).toHaveLength(1);
      const storedQuotePdf = await storageProvider.download(qSendRes.body.pdfStorageKey as string);
      expect(emailProvider.sentMessages[0].attachments![0].content.equals(storedQuotePdf)).toBe(
        true,
      );
    }

    // 3. issue + edit on draft invoices and quotations -> PDF total/lines ALWAYS match stored lines
    for (let i = 0; i < ROUNDS; i++) {
      let lastCapturedDef = '';
      const origGenerate = pdfService.generate.bind(pdfService);
      const spy = vi.spyOn(pdfService, 'generate').mockImplementation(async (docDef) => {
        lastCapturedDef = JSON.stringify(docDef);
        return origGenerate(docDef);
      });
      try {
        const inv = (
          await request(app.getHttpServer())
            .post('/api/v1/invoicing/invoices')
            .set('Authorization', `Bearer ${org.accessToken}`)
            .send({
              customerId: customer.id,
              currencyCode: 'USD',
              dueDate: '2027-06-30',
              items: [{ catalogItemId: itemA.id, quantity: 1, name: 'Original Service' }],
            })
            .expect(201)
        ).body as { id: string };

        const [issueRes, editRes] = await Promise.all([
          request(app.getHttpServer())
            .post(`/api/v1/invoicing/invoices/${inv.id}/issue`)
            .set('Authorization', `Bearer ${org.accessToken}`),
          request(app.getHttpServer())
            .patch(`/api/v1/invoicing/invoices/${inv.id}`)
            .set('Authorization', `Bearer ${org.accessToken}`)
            .send({ items: [{ catalogItemId: itemB.id, quantity: 1, name: 'Edited Service' }] }),
        ]);

        expect(issueRes.status).toBe(201);
        expect([200, 400]).toContain(editRes.status);

        const finalInv = (
          await request(app.getHttpServer())
            .get(`/api/v1/invoicing/invoices/${inv.id}`)
            .set('Authorization', `Bearer ${org.accessToken}`)
            .expect(200)
        ).body as { totalAmount: number; items: Array<{ name: string }> };

        if (editRes.status === 200) {
          expect(finalInv.totalAmount).toBe(35000);
          expect(lastCapturedDef).toContain('Edited Service');
          expect(lastCapturedDef).not.toContain('Original Service');
        } else {
          expect(finalInv.totalAmount).toBe(10000);
          expect(lastCapturedDef).toContain('Original Service');
          expect(lastCapturedDef).not.toContain('Edited Service');
        }

        lastCapturedDef = '';
        const quote = (
          await request(app.getHttpServer())
            .post('/api/v1/sales/quotations')
            .set('Authorization', `Bearer ${org.accessToken}`)
            .send({
              customerId: customer.id,
              currencyCode: 'USD',
              items: [{ catalogItemId: itemA.id, quantity: 1, name: 'Original Service' }],
            })
            .expect(201)
        ).body as { id: string };

        const [qIssueRes, qEditRes] = await Promise.all([
          request(app.getHttpServer())
            .post(`/api/v1/sales/quotations/${quote.id}/issue`)
            .set('Authorization', `Bearer ${org.accessToken}`),
          request(app.getHttpServer())
            .patch(`/api/v1/sales/quotations/${quote.id}`)
            .set('Authorization', `Bearer ${org.accessToken}`)
            .send({ items: [{ catalogItemId: itemB.id, quantity: 1, name: 'Edited Service' }] }),
        ]);

        expect(qIssueRes.status).toBe(201);
        expect([200, 400]).toContain(qEditRes.status);

        const finalQuote = (
          await request(app.getHttpServer())
            .get(`/api/v1/sales/quotations/${quote.id}`)
            .set('Authorization', `Bearer ${org.accessToken}`)
            .expect(200)
        ).body as { totalAmount: number };

        if (qEditRes.status === 200) {
          expect(finalQuote.totalAmount).toBe(35000);
          expect(lastCapturedDef).toContain('Edited Service');
          expect(lastCapturedDef).not.toContain('Original Service');
        } else {
          expect(finalQuote.totalAmount).toBe(10000);
          expect(lastCapturedDef).toContain('Original Service');
          expect(lastCapturedDef).not.toContain('Edited Service');
        }
      } finally {
        spy.mockRestore();
      }
    }
  }, 60000);

  it('G1: allows emailing again twice when application Date is 60s behind the database clock (invoice and quotation)', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Clock Skew Co',
    });
    const item = await createCatalogItem(app, org, { priceAmount: 15000, currencyCode: 'USD' });
    const customer = await createCustomerDirect(org.accessToken, {
      name: 'Skew Client',
      email: 'skew@client.test',
    });

    const draftInv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-06-30',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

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

    emailProvider.sentMessages.length = 0;

    // Set application clock 60s behind real / database time
    const realNow = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(realNow - 60_000);
    try {
      // Invoice: send draft + email again twice -> all 201, 3 emails
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);

      expect(emailProvider.sentMessages).toHaveLength(3);

      // Quotation: send draft + email again twice -> all 201, 3 emails
      emailProvider.sentMessages.length = 0;
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/send`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);

      expect(emailProvider.sentMessages).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
