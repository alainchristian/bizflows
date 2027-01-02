import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { EMAIL_PROVIDER } from '../src/common/email/email-provider.interface.js';
import { MemoryEmailProvider } from '../src/common/email/memory-email.provider.js';
import { PlatformDataSourceService } from '../src/platform/platform-data-source.service.js';
import { UsersService } from '../src/users/users.service.js';
import { createCatalogItem, createCustomer } from './utils/sales-fixtures.js';
import { createOrganizationWithOwner } from './utils/tenant-fixtures.js';

describe('Connection Pool & Transaction Safety (F1, F2, F4 e2e)', () => {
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

  async function countIdleInTransaction(): Promise<number> {
    const platformDb = app.get(PlatformDataSourceService);
    const [row] = (await platformDb.query(
      `SELECT COUNT(*)::int AS cnt
       FROM pg_stat_activity
       WHERE usename = 'bizflow_app' AND state = 'idle in transaction'`,
    )) as Array<{ cnt: number }>;
    return row.cnt;
  }

  it('F1: 20 unknown paths and wrong methods leak zero connections; /health and signed-in requests still succeed', async () => {
    const owner = await createOrganizationWithOwner(app);

    for (let i = 0; i < 12; i += 1) {
      await request(app.getHttpServer())
        .get(`/api/v1/does-not-exist-${i}`)
        .expect(404);
    }
    for (let i = 0; i < 12; i += 1) {
      await request(app.getHttpServer())
        .delete('/api/v1/auth/me')
        .expect(404);
    }

    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(await countIdleInTransaction()).toBe(0);
  });

  it('F2: 20 simultaneous requests to reset-password, verify-email, auth/me, invoice send, and quotation send all complete without deadlock or leaked connections', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, {
      name: 'Pool Stress Customer',
      email: `pool-${randomUUID()}@example.com`,
    });
    const item = await createCatalogItem(app, owner, { priceAmount: 10000, currencyCode: 'USD' });

    const inv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2027-06-30',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    const quote = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/quotations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };

    // 20 simultaneous POST /auth/reset-password (junk token)
    const resetResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(app.getHttpServer())
          .post('/api/v1/auth/reset-password')
          .send({ token: 'junk-token', password: 'ValidPassword1!' }),
      ),
    );
    expect(resetResults.every((r) => r.status === 400)).toBe(true);

    // 20 simultaneous POST /auth/verify-email (junk token)
    const verifyResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(app.getHttpServer())
          .post('/api/v1/auth/verify-email')
          .send({ token: 'junk-token' }),
      ),
    );
    expect(verifyResults.every((r) => r.status === 400)).toBe(true);

    // 20 simultaneous GET /auth/me (signed in)
    const meResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(app.getHttpServer())
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${owner.accessToken}`),
      ),
    );
    expect(meResults.every((r) => r.status === 200)).toBe(true);

    // 20 simultaneous POST /invoicing/invoices/:id/send
    // With the email concurrency cap strictly below DB_POOL_MAX (INSTRUCTION-017 Part B),
    // excess simultaneous sends fail fast with 503 rather than exhausting the DB pool.
    const invSendResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
          .set('Authorization', `Bearer ${owner.accessToken}`),
      ),
    );
    expect(invSendResults.every((r) => (r.status >= 200 && r.status < 500) || r.status === 503)).toBe(true);
    expect(invSendResults.some((r) => r.status === 201)).toBe(true);

    // 20 simultaneous POST /sales/quotations/:id/send
    const quoteSendResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(app.getHttpServer())
          .post(`/api/v1/sales/quotations/${quote.id}/send`)
          .set('Authorization', `Bearer ${owner.accessToken}`),
      ),
    );
    expect(quoteSendResults.every((r) => (r.status >= 200 && r.status < 500) || r.status === 503)).toBe(true);
    expect(quoteSendResults.some((r) => r.status === 201)).toBe(true);

    expect(await countIdleInTransaction()).toBe(0);
  });

  it('F4: password reset rolls back token consumption if updating the user fails so the link is not burned', async () => {
    const email = `f4-rollback-${randomUUID()}@example.com`;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'InitialPassword1!', fullName: 'Rollback Tester' })
      .expect(201);

    const emailProvider = app.get<MemoryEmailProvider>(EMAIL_PROVIDER);
    const beforeCount = emailProvider.sentMessages.filter((m) => m.to === email).length;
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);

    // Wait for async reset email
    let resetMail = '';
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const matches = emailProvider.sentMessages.filter((m) => m.to === email);
      if (matches.length > beforeCount) {
        resetMail = matches[matches.length - 1].text;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    const token = /\/reset-password#([A-Za-z0-9_-]+)/.exec(resetMail)![1];

    // Simulate a failure between token consumption and password update
    const usersService = app.get(UsersService);
    const spy = vi
      .spyOn(usersService, 'applyPasswordReset')
      .mockRejectedValueOnce(new Error('Simulated DB failure during password update'));

    try {
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'NewPassword2!' })
        .expect(500);
    } finally {
      spy.mockRestore();
    }

    // Because reset ran in ONE transaction, the token was NOT burned and still succeeds on retry!
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'NewPassword2!' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'NewPassword2!' })
      .expect(200);
  });
});
