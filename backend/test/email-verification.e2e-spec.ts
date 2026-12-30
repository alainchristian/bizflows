import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { hashAuthActionToken } from '../src/auth/auth-action-tokens.service.js';
import { INVALID_VERIFICATION_TOKEN_MESSAGE } from '../src/auth/auth.service.js';
import { EMAIL_PROVIDER } from '../src/common/email/email-provider.interface.js';
import { MemoryEmailProvider } from '../src/common/email/memory-email.provider.js';
import { EMAIL_NOT_VERIFIED_CODE } from '../src/common/guards/email-verified.guard.js';
import { createCatalogItem, createCustomer } from './utils/sales-fixtures.js';
import { createOrganizationWithOwner } from './utils/tenant-fixtures.js';

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

function extractVerifyToken(emailProvider: MemoryEmailProvider, email: string): string {
  const normalized = email.trim().toLowerCase();
  const msg = [...emailProvider.sentMessages]
    .reverse()
    .find((m) => m.to.toLowerCase() === normalized && m.text.includes('/verify-email#'));
  if (!msg) {
    throw new Error(`No verification email found for ${normalized}`);
  }
  const match = /\/verify-email#([A-Za-z0-9_-]+)/.exec(msg.text);
  if (!match) {
    throw new Error(`No token found in verification email for ${normalized}`);
  }
  return match[1];
}

async function waitForNewVerifyToken(
  emailProvider: MemoryEmailProvider,
  email: string,
  previousCount: number,
): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const matches = emailProvider.sentMessages.filter(
      (m) => m.to.toLowerCase() === normalized && m.text.includes('/verify-email#'),
    );
    if (matches.length > previousCount) {
      const match = /\/verify-email#([A-Za-z0-9_-]+)/.exec(matches[matches.length - 1].text);
      if (match) {
        return match[1];
      }
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for verification email for ${normalized}`);
}

function countVerifyEmails(emailProvider: MemoryEmailProvider, email: string): number {
  const normalized = email.trim().toLowerCase();
  return emailProvider.sentMessages.filter(
    (m) => m.to.toLowerCase() === normalized && m.text.includes('/verify-email#'),
  ).length;
}

describe('Email Verification (e2e)', () => {
  let app: INestApplication<App>;
  let emailProvider: MemoryEmailProvider;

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

    emailProvider = app.get<MemoryEmailProvider>(EMAIL_PROVIDER);
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses invitation accept, invoice send, and quotation send with 403 EMAIL_NOT_VERIFIED before status/PDF changes, then allows all three after verifying', async () => {
    // 1. Register an unverified user -> sends verification email, GET /auth/me says emailVerified: false
    const ownerEmail = uniqueEmail('unverified-owner');
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: ownerEmail, password: 'OwnerPassword1!', fullName: 'Unverified Owner' })
      .expect(201);

    const ownerToken = reg.body.accessToken as string;
    const ownerUserId = reg.body.user.id as string;
    expect(reg.body.user.emailVerified).toBe(false);

    const meBefore = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(meBefore.body.emailVerified).toBe(false);
    expect(meBefore.body.emailVerifiedAt).toBeNull();

    const firstToken = extractVerifyToken(emailProvider, ownerEmail);

    // 2. Unverified user CAN sign in, create a business, customer, catalog item, draft invoice, draft quotation
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ownerEmail, password: 'OwnerPassword1!' })
      .expect(200);

    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Unverified Biz', countryCode: 'RW', baseCurrency: 'RWF' })
      .expect(201);
    const orgId = orgRes.body.id as string;

    const ownerFixture = {
      email: ownerEmail,
      accessToken: ownerToken,
      userId: ownerUserId,
      organizationId: orgId,
      organizationName: 'Unverified Biz',
    };

    const customer = await createCustomer(app, ownerFixture, {
      name: 'Client One',
      email: uniqueEmail('client'),
    });
    const item = await createCatalogItem(app, ownerFixture, {
      priceAmount: 500000,
      currencyCode: 'RWF',
    });

    const draftInvoice = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'RWF',
          dueDate: '2027-06-30',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    const draftQuotation = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'RWF',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    // 3. Sending invoice or quotation while unverified -> 403 EMAIL_NOT_VERIFIED, status stays draft, no PDF
    const sendInvRefused = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInvoice.id}/send`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);
    expect(sendInvRefused.body.code).toBe(EMAIL_NOT_VERIFIED_CODE);

    const invCheck = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${draftInvoice.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(invCheck.body.status).toBe('draft');
    expect(invCheck.body.pdfStorageKey).toBeNull();

    const sendQuoteRefused = await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuotation.id}/send`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);
    expect(sendQuoteRefused.body.code).toBe(EMAIL_NOT_VERIFIED_CODE);

    const quoteCheck = await request(app.getHttpServer())
      .get(`/api/v1/sales/quotations/${draftQuotation.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(quoteCheck.body.status).toBe('draft');
    expect(quoteCheck.body.pdfStorageKey).toBeNull();

    // 4. Resend verification supersedes firstToken; expired token fails; parallel verify -> one 200, one 400
    const beforeOwnerResend = countVerifyEmails(emailProvider, ownerEmail);
    await request(app.getHttpServer())
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const secondToken = await waitForNewVerifyToken(emailProvider, ownerEmail, beforeOwnerResend);
    expect(secondToken).not.toBe(firstToken);

    const superseded = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: firstToken })
      .expect(400);
    expect(superseded.body.message).toBe(INVALID_VERIFICATION_TOKEN_MESSAGE);

    // Parallel verify with secondToken -> exactly one 200 and one 400
    const [v1, v2] = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/auth/verify-email').send({ token: secondToken }),
      request(app.getHttpServer()).post('/api/v1/auth/verify-email').send({ token: secondToken }),
    ]);
    expect([v1.status, v2.status].sort()).toEqual([200, 400]);

    const meAfter = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(meAfter.body.emailVerified).toBe(true);
    expect(meAfter.body.emailVerifiedAt).not.toBeNull();

    // 5. After verifying, sending invoice and quotation both succeed
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draftInvoice.id}/send`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/sales/quotations/${draftQuotation.id}/send`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    // 6. Accepting an invitation while unverified -> 403 EMAIL_NOT_VERIFIED, then succeeds after verifying
    const verifiedOrg = await createOrganizationWithOwner(app);
    const inviteeEmail = uniqueEmail('unverified-invitee');
    const invite = await request(app.getHttpServer())
      .post('/api/v1/organizations/current/invitations')
      .set('Authorization', `Bearer ${verifiedOrg.accessToken}`)
      .send({ email: inviteeEmail, role: 'member' })
      .expect(201);

    const inviteeReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: inviteeEmail, password: 'InviteePassword1!', fullName: 'Invitee' })
      .expect(201);
    const inviteeToken = inviteeReg.body.accessToken as string;

    const acceptRefused = await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invite.body.id}/accept`)
      .set('Authorization', `Bearer ${inviteeToken}`)
      .expect(403);
    expect(acceptRefused.body.code).toBe(EMAIL_NOT_VERIFIED_CODE);

    // Expired verification token is rejected with the same error
    const inviteeVerifyToken = extractVerifyToken(emailProvider, inviteeEmail);
    const dataSource = app.get(DataSource);
    await dataSource.query(
      `UPDATE auth_action_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = $1`,
      [hashAuthActionToken(inviteeVerifyToken)],
    );
    const expiredVerify = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: inviteeVerifyToken })
      .expect(400);
    expect(expiredVerify.body.message).toBe(INVALID_VERIFICATION_TOKEN_MESSAGE);

    // Resend fresh token, verify, and accept invitation -> 201
    const beforeInviteeResend = countVerifyEmails(emailProvider, inviteeEmail);
    await request(app.getHttpServer())
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${inviteeToken}`)
      .expect(200);
    const freshToken = await waitForNewVerifyToken(emailProvider, inviteeEmail, beforeInviteeResend);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: freshToken })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invite.body.id}/accept`)
      .set('Authorization', `Bearer ${inviteeToken}`)
      .expect(201);
  });

  it('does not fail or undo registration when the email provider throws', async () => {
    const email = uniqueEmail('mail-down');
    const spy = vi
      .spyOn(emailProvider, 'send')
      .mockRejectedValueOnce(new Error('SMTP connection refused'));

    try {
      const reg = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: 'SafePassword1!', fullName: 'Mail Down User' })
        .expect(201);

      expect(reg.body.user.email).toBe(email);
      expect(reg.body.user.emailVerified).toBe(false);

      // User was persisted and can log in
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'SafePassword1!' })
        .expect(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('POST /auth/resend-verification returns immediately and sends mail after the response', async () => {
    const email = uniqueEmail('async-resend');
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'AsyncPassword1!', fullName: 'Async Resend User' })
      .expect(201);
    const accessToken = reg.body.accessToken as string;

    let mailStarted = false;
    let releaseMail!: () => void;
    const mailGate = new Promise<void>((resolve) => {
      releaseMail = resolve;
    });

    const spy = vi.spyOn(emailProvider, 'send').mockImplementationOnce(async () => {
      mailStarted = true;
      await mailGate;
    });

    try {
      const start = Date.now();
      await request(app.getHttpServer())
        .post('/api/v1/auth/resend-verification')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      const elapsed = Date.now() - start;

      // Response returned without waiting for mailGate to resolve
      expect(elapsed).toBeLessThan(1500);

      // Give setImmediate a tick to invoke the email provider
      const deadline = Date.now() + 1000;
      while (!mailStarted && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(mailStarted).toBe(true);
    } finally {
      releaseMail();
      spy.mockRestore();
    }
  });
});
