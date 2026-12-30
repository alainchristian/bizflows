import { randomBytes } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { PERMISSION_METADATA_KEY } from './../src/common/decorators/require-permission.decorator.js';
import { PdfService } from './../src/common/pdf/pdf.service.js';
import { Permission } from './../src/common/permissions/permission.enum.js';
import * as rolePermissions from './../src/common/permissions/role-permissions.js';
import { MemoryStorageProvider } from './../src/common/storage/memory-storage.provider.js';
import { STORAGE_PROVIDER } from './../src/common/storage/storage-provider.interface.js';
import { DocumentShareLinksController } from './../src/document-sharing/document-share-links.controller.js';
import { PlatformDataSourceService } from './../src/platform/platform-data-source.service.js';
import { createCatalogItem } from './utils/sales-fixtures.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
  type TenantFixture,
} from './utils/tenant-fixtures.js';

function extractTokenFromUrl(url: string): string {
  const parts = url.split('/d/');
  expect(parts).toHaveLength(2);
  return parts[1];
}

function assertPublicSecurityHeaders(res: request.Response) {
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers['referrer-policy']).toBe('no-referrer');
  expect(res.headers['x-robots-tag']).toBe('noindex');
}

function getMigrationTestDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

describe('Secure document share links (INSTRUCTION-014)', () => {
  let app: INestApplication<App>;
  let storageProvider: MemoryStorageProvider;
  let pdfService: PdfService;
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

    storageProvider = app.get<MemoryStorageProvider>(STORAGE_PROVIDER);
    pdfService = app.get(PdfService);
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
    input: { name: string; email?: string | null },
  ) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(input)
      .expect(201);
    return res.body as { id: string; name: string; email: string | null };
  }

  async function createIssuedInvoiceAndQuotation(org: TenantFixture) {
    const item = await createCatalogItem(app, org, {
      priceAmount: 50000,
      currencyCode: 'USD',
    });
    const customer = await createCustomerDirect(org.accessToken, {
      name: 'Secret Email Client',
      email: 'private-client@example.test',
    });

    const draftInv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-08-15',
          notes: 'INTERNAL PRIVATE INVOICE NOTE',
          items: [{ catalogItemId: item.id, quantity: 2 }],
        })
        .expect(201)
    ).body as { id: string };

    const issuedInv = (
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${draftInv.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201)
    ).body as {
      id: string;
      number: number;
      numberPrefix: string;
      pdfStorageKey: string;
      totalAmount: number;
    };

    const draftQuote = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          validUntil: '2027-09-01',
          notes: 'INTERNAL PRIVATE QUOTATION NOTE',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    const issuedQuote = (
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${draftQuote.id}/issue`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201)
    ).body as {
      id: string;
      number: number;
      pdfStorageKey: string;
      totalAmount: number;
    };

    return { item, customer, issuedInv, issuedQuote };
  }

  it('creates, re-reads, serves exact public fields + stored PDF bytes, tracks payments & credit notes, revokes, rotates, and audits without tokens', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Share Lifecycle Co',
    });
    const { issuedInv, issuedQuote } = await createIssuedInvoiceAndQuotation(org);

    const expectedBase = (process.env.APP_BASE_URL ?? 'http://localhost:5173').replace(/\/+$/, '');

    // 1. Before creating, GET returns active: false
    const emptyInvLink = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(emptyInvLink.body).toEqual({ active: false, url: null, createdAt: null });

    const emptyQuoteLink = await request(app.getHttpServer())
      .get(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(emptyQuoteLink.body).toEqual({ active: false, url: null, createdAt: null });

    // 2. Create share links for invoice and quotation
    const createdInvLink = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    expect(createdInvLink.body.active).toBe(true);
    expect(createdInvLink.body.url).toMatch(new RegExp(`^${expectedBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/d/[A-Za-z0-9_-]{43}$`));

    const createdQuoteLink = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    expect(createdQuoteLink.body.active).toBe(true);
    expect(createdQuoteLink.body.url).toMatch(new RegExp(`^${expectedBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/d/[A-Za-z0-9_-]{43}$`));

    const invToken = extractTokenFromUrl(createdInvLink.body.url as string);
    const quoteToken = extractTokenFromUrl(createdQuoteLink.body.url as string);
    expect(invToken).not.toBe(quoteToken);
    expect(invToken).not.toContain(issuedInv.id);
    expect(quoteToken).not.toContain(issuedQuote.id);

    // 3. Re-reading returns the exact same active URL
    const rereadInv = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(rereadInv.body.url).toBe(createdInvLink.body.url);

    const rereadQuote = await request(app.getHttpServer())
      .get(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(rereadQuote.body.url).toBe(createdQuoteLink.body.url);

    // 4. Public JSON returns EXACT listed fields (no ids, emails, notes, other docs) + security headers
    const pubInvRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${invToken}`)
      .expect(200);
    assertPublicSecurityHeaders(pubInvRes);
    expect(Object.keys(pubInvRes.body).sort()).toEqual([
      'balanceDue',
      'businessName',
      'creditedAmount',
      'currency',
      'customerName',
      'documentNumber',
      'documentType',
      'dueDate',
      'issueDate',
      'paidAmount',
      'status',
      'totalAmount',
    ]);
    expect(pubInvRes.body).toMatchObject({
      documentType: 'invoice',
      businessName: 'Share Lifecycle Co',
      customerName: 'Secret Email Client',
      documentNumber: `${issuedInv.numberPrefix}${String(issuedInv.number).padStart(4, '0')}`,
      dueDate: '2027-08-15',
      status: 'sent',
      totalAmount: 100000,
      paidAmount: 0,
      creditedAmount: 0,
      balanceDue: 100000,
      currency: 'USD',
    });
    expect(pubInvRes.body.issueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const pubInvRaw = JSON.stringify(pubInvRes.body);
    expect(pubInvRaw).not.toContain(issuedInv.id);
    expect(pubInvRaw).not.toContain(org.organizationId);
    expect(pubInvRaw).not.toContain('private-client@example.test');
    expect(pubInvRaw).not.toContain('INTERNAL PRIVATE INVOICE NOTE');

    const pubQuoteRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${quoteToken}`)
      .expect(200);
    assertPublicSecurityHeaders(pubQuoteRes);
    expect(Object.keys(pubQuoteRes.body).sort()).toEqual([
      'businessName',
      'canRespond',
      'currency',
      'customerName',
      'documentNumber',
      'documentType',
      'issueDate',
      'respondedAt',
      'responseOutcome',
      'status',
      'totalAmount',
      'validUntil',
    ]);
    expect(pubQuoteRes.body).toMatchObject({
      documentType: 'quotation',
      businessName: 'Share Lifecycle Co',
      customerName: 'Secret Email Client',
      documentNumber: `Q-${String(issuedQuote.number).padStart(4, '0')}`,
      validUntil: '2027-09-01',
      status: 'sent',
      totalAmount: 50000,
      currency: 'USD',
    });
    const pubQuoteRaw = JSON.stringify(pubQuoteRes.body);
    expect(pubQuoteRaw).not.toContain(issuedQuote.id);
    expect(pubQuoteRaw).not.toContain('private-client@example.test');
    expect(pubQuoteRaw).not.toContain('INTERNAL PRIVATE QUOTATION NOTE');

    // 5. Public PDF streams exact stored bytes and NEVER calls PdfService.generate
    const generateSpy = vi.spyOn(pdfService, 'generate');
    try {
      const storedInvPdf = await storageProvider.download(issuedInv.pdfStorageKey);
      const pubInvPdfRes = await request(app.getHttpServer())
        .get(`/api/v1/public/documents/${invToken}/pdf`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      assertPublicSecurityHeaders(pubInvPdfRes);
      expect(pubInvPdfRes.headers['content-type']).toContain('application/pdf');
      expect(Buffer.compare(pubInvPdfRes.body as Buffer, storedInvPdf)).toBe(0);

      const storedQuotePdf = await storageProvider.download(issuedQuote.pdfStorageKey);
      const pubQuotePdfRes = await request(app.getHttpServer())
        .get(`/api/v1/public/documents/${quoteToken}/pdf`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      assertPublicSecurityHeaders(pubQuotePdfRes);
      expect(pubQuotePdfRes.headers['content-type']).toContain('application/pdf');
      expect(Buffer.compare(pubQuotePdfRes.body as Buffer, storedQuotePdf)).toBe(0);

      expect(generateSpy).not.toHaveBeenCalled();
    } finally {
      generateSpy.mockRestore();
    }

    // 6. Balance follows a payment and a credit note
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({
        invoiceId: issuedInv.id,
        amount: 35000,
        method: 'bank_transfer',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${issuedInv.id}/credit-notes`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .send({
        amount: 15000,
        reason: 'Agreed discount',
      })
      .expect(201);

    const updatedPubInv = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${invToken}`)
      .expect(200);
    expect(updatedPubInv.body).toMatchObject({
      totalAmount: 100000,
      paidAmount: 35000,
      creditedAmount: 15000,
      balanceDue: 50000,
      status: 'partially_paid',
    });

    // 7. Switch off links -> old tokens die (404), new links are different, audit logs have no token
    await request(app.getHttpServer())
      .delete(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);

    await request(app.getHttpServer()).get(`/api/v1/public/documents/${invToken}`).expect(404);
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${invToken}/pdf`).expect(404);
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${quoteToken}`).expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${quoteToken}/pdf`)
      .expect(404);

    // Re-create after switching off -> different token, old stays dead
    const rotatedInvLink = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    const newInvToken = extractTokenFromUrl(rotatedInvLink.body.url as string);
    expect(newInvToken).not.toBe(invToken);
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${invToken}`).expect(404);
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${newInvToken}`).expect(200);

    const rotatedQuoteLink = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    const newQuoteToken = extractTokenFromUrl(rotatedQuoteLink.body.url as string);
    expect(newQuoteToken).not.toBe(quoteToken);
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${quoteToken}`).expect(404);
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${newQuoteToken}`).expect(200);

    // Audit logs recorded for create and revoke, NEVER containing any token
    const invAudits = await queryAuditLogs(org.organizationId, org.userId, 'invoice', issuedInv.id);
    expect(invAudits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['invoice.share_link_created', 'invoice.share_link_revoked']),
    );
    const invAuditSerialized = JSON.stringify(invAudits);
    expect(invAuditSerialized).not.toContain(invToken);
    expect(invAuditSerialized).not.toContain(newInvToken);

    const quoteAudits = await queryAuditLogs(
      org.organizationId,
      org.userId,
      'quotation',
      issuedQuote.id,
    );
    expect(quoteAudits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['quotation.share_link_created', 'quotation.share_link_revoked']),
    );
    const quoteAuditSerialized = JSON.stringify(quoteAudits);
    expect(quoteAuditSerialized).not.toContain(quoteToken);
    expect(quoteAuditSerialized).not.toContain(newQuoteToken);
  });

  it('enforces tenant isolation (404), permission guard (403), unverified user (403), and refuses draft & void documents (400)', async () => {
    const orgA = await createOrganizationWithOwner(app, { organizationName: 'Share Guard A' });
    const orgB = await createOrganizationWithOwner(app, { organizationName: 'Share Guard B' });
    const memberA = await inviteAndAcceptMember(app, orgA, 'member');

    const { item, customer, issuedInv, issuedQuote } = await createIssuedInvoiceAndQuotation(orgA);

    // Draft invoice and draft quotation -> refused (400)
    const draftInv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-08-15',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    const draftQuote = (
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

    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInv.id}/share-link`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuote.id}/share-link`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(400);

    // Void invoice -> refused (400)
    const toVoid = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-08-15',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${toVoid.id}/issue`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${toVoid.id}/void`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${toVoid.id}/share-link`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(400);

    // Create active links in Org A
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .expect(201);

    // Another business (Org B) cannot create, read, or switch off Org A's links (404)
    for (const path of [
      `/api/v1/invoicing/invoices/${issuedInv.id}/share-link`,
      `/api/v1/sales/quotations/${issuedQuote.id}/share-link`,
    ]) {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .post(path)
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .delete(path)
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .expect(404);
    }

    // Permission metadata + 403 when role lacks send permission
    const reflector = new Reflector();
    expect(
      reflector.get(
        PERMISSION_METADATA_KEY,
        DocumentShareLinksController.prototype.createInvoiceShareLink,
      ),
    ).toBe(Permission.INVOICING_INVOICES_SEND);
    expect(
      reflector.get(
        PERMISSION_METADATA_KEY,
        DocumentShareLinksController.prototype.revokeInvoiceShareLink,
      ),
    ).toBe(Permission.INVOICING_INVOICES_SEND);
    expect(
      reflector.get(
        PERMISSION_METADATA_KEY,
        DocumentShareLinksController.prototype.createQuotationShareLink,
      ),
    ).toBe(Permission.SALES_QUOTATIONS_SEND);
    expect(
      reflector.get(
        PERMISSION_METADATA_KEY,
        DocumentShareLinksController.prototype.revokeQuotationShareLink,
      ),
    ).toBe(Permission.SALES_QUOTATIONS_SEND);

    const permSpy = vi.spyOn(rolePermissions, 'roleHasPermission').mockReturnValue(false);
    try {
      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .delete(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .delete(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
        .set('Authorization', `Bearer ${memberA.accessToken}`)
        .expect(403);
    } finally {
      permSpy.mockRestore();
    }

    // Unverified user -> 403 EMAIL_NOT_VERIFIED on create
    await dataSource.query(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
      memberA.userId,
    ]);
    const unverifiedInv = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${memberA.accessToken}`)
      .expect(403);
    expect(unverifiedInv.body.code).toBe('EMAIL_NOT_VERIFIED');

    const unverifiedQuote = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${memberA.accessToken}`)
      .expect(403);
    expect(unverifiedQuote.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('returns identical 404 for malformed, unknown, revoked, and suspended links; handles voided invoice and expired business', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Status Edge Co',
    });
    const { issuedInv, issuedQuote } = await createIssuedInvoiceAndQuotation(org);

    // Create links for invoice & quotation
    const invLinkRes = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    const invToken = extractTokenFromUrl(invLinkRes.body.url as string);

    const quoteLinkRes = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    const quoteToken = extractTokenFromUrl(quoteLinkRes.body.url as string);

    // Create & revoke a link to get a switched-off token
    const revokedLinkRes = await request(app.getHttpServer())
      .delete(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(200);
    expect(revokedLinkRes.body.active).toBe(false);
    const switchedOffToken = quoteToken;

    // Re-create a fresh active quotation link for later tests
    const activeQuoteRes = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);
    const activeQuoteToken = extractTokenFromUrl(activeQuoteRes.body.url as string);

    const malformedToken = 'not-a-valid-token-at-all';
    const unknownToken = randomBytes(32).toString('base64url');

    // Suspend the business
    await platformDb.query(
      `INSERT INTO organization_status (organization_id, status, reason, changed_at)
       VALUES ($1, 'suspended', 'INSTRUCTION-014 suspension check', now())
       ON CONFLICT (organization_id)
       DO UPDATE SET status = 'suspended', reason = EXCLUDED.reason, changed_at = now()`,
      [org.organizationId],
    );

    const malformedRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${malformedToken}`)
      .expect(404);
    const unknownRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${unknownToken}`)
      .expect(404);
    const switchedOffRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${switchedOffToken}`)
      .expect(404);
    const suspendedInvRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${invToken}`)
      .expect(404);
    const suspendedQuoteRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${activeQuoteToken}`)
      .expect(404);

    for (const res of [
      malformedRes,
      unknownRes,
      switchedOffRes,
      suspendedInvRes,
      suspendedQuoteRes,
    ]) {
      assertPublicSecurityHeaders(res);
      expect(res.body).toEqual(malformedRes.body);
    }

    // Same identical 404 on PDF endpoint
    const malformedPdfRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${malformedToken}/pdf`)
      .expect(404);
    const unknownPdfRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${unknownToken}/pdf`)
      .expect(404);
    const switchedOffPdfRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${switchedOffToken}/pdf`)
      .expect(404);
    const suspendedPdfRes = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${invToken}/pdf`)
      .expect(404);
    for (const res of [malformedPdfRes, unknownPdfRes, switchedOffPdfRes, suspendedPdfRes]) {
      assertPublicSecurityHeaders(res);
      expect(res.body).toEqual(malformedPdfRes.body);
    }

    // Unsuspend business -> links work again
    await platformDb.query(
      `UPDATE organization_status SET status = 'active', changed_at = now() WHERE organization_id = $1`,
      [org.organizationId],
    );
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${invToken}`).expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${activeQuoteToken}`)
      .expect(200);

    // Expire the business's subscription -> read-only business keeps existing links working!
    await adminDb.query(
      `UPDATE subscriptions
          SET trial_ends_at = now() - interval '2 days',
              paid_until = NULL,
              free_chosen_at = NULL,
              plan_code = 'free'
        WHERE organization_id = $1`,
      [org.organizationId],
    );
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${invToken}`).expect(200);
    await request(app.getHttpServer()).get(`/api/v1/public/documents/${invToken}/pdf`).expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${activeQuoteToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${activeQuoteToken}/pdf`)
      .expect(200);

    // Restore active subscription so we can void the invoice
    await adminDb.query(
      `UPDATE subscriptions
          SET trial_ends_at = now() + interval '14 days'
        WHERE organization_id = $1`,
      [org.organizationId],
    );

    // Void the invoice -> public JSON says void (cancelled) with NO balance/paid/credited, and PDF returns 404
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${issuedInv.id}/void`)
      .set('Authorization', `Bearer ${org.accessToken}`)
      .expect(201);

    const voidedPub = await request(app.getHttpServer())
      .get(`/api/v1/public/documents/${invToken}`)
      .expect(200);
    assertPublicSecurityHeaders(voidedPub);
    expect(voidedPub.body.status).toBe('void');
    expect('balanceDue' in voidedPub.body).toBe(false);
    expect('paidAmount' in voidedPub.body).toBe(false);
    expect('creditedAmount' in voidedPub.body).toBe(false);

    await request(app.getHttpServer()).get(`/api/v1/public/documents/${invToken}/pdf`).expect(404);
  });

  it('serializes two simultaneous creates so only one active link exists per document', async () => {
    const org = await createOrganizationWithOwner(app, {
      organizationName: 'Concurrent Share Co',
    });
    const { issuedInv, issuedQuote } = await createIssuedInvoiceAndQuotation(org);

    const [invA, invB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
        .set('Authorization', `Bearer ${org.accessToken}`),
      request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${issuedInv.id}/share-link`)
        .set('Authorization', `Bearer ${org.accessToken}`),
    ]);
    expect(invA.status).toBe(201);
    expect(invB.status).toBe(201);
    expect(invA.body.url).toBe(invB.body.url);

    const [quoteA, quoteB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
        .set('Authorization', `Bearer ${org.accessToken}`),
      request(app.getHttpServer())
        .post(`/api/v1/sales/quotations/${issuedQuote.id}/share-link`)
        .set('Authorization', `Bearer ${org.accessToken}`),
    ]);
    expect(quoteA.status).toBe(201);
    expect(quoteB.status).toBe(201);
    expect(quoteA.body.url).toBe(quoteB.body.url);

    // Verify in DB under RLS that exactly 1 active link exists for each document
    const qr = dataSource.createQueryRunner();
    await qr.connect();
    try {
      await qr.query("SELECT set_config('app.current_org_id', $1, false)", [org.organizationId]);
      const invRows = (await qr.query(
        `SELECT id FROM document_share_links WHERE document_type = 'invoice' AND document_id = $1 AND revoked_at IS NULL`,
        [issuedInv.id],
      )) as Array<{ id: string }>;
      const quoteRows = (await qr.query(
        `SELECT id FROM document_share_links WHERE document_type = 'quotation' AND document_id = $1 AND revoked_at IS NULL`,
        [issuedQuote.id],
      )) as Array<{ id: string }>;
      expect(invRows).toHaveLength(1);
      expect(quoteRows).toHaveLength(1);
    } finally {
      await qr.release();
    }
  });

  it('rate limits public endpoints with PUBLIC_SHARE_THROTTLE_LIMIT (429) independently of auth limits', async () => {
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
          .get(`/api/v1/public/documents/${dummyToken}`)
          .expect(404);
        assertPublicSecurityHeaders(res);
      }

      const limitedRes = await request(throttledApp.getHttpServer())
        .get(`/api/v1/public/documents/${dummyToken}`)
        .expect(429);
      assertPublicSecurityHeaders(limitedRes);

      // Auth endpoint is unaffected by the publicShare rate limit
      const authRes = await request(throttledApp.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'nonexistent@example.com', password: 'wrong-password-1' });
      expect(authRes.status).toBe(401);
    } finally {
      await throttledApp.close();
    }
  });
});
