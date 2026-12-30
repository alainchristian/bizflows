import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getOptionsToken } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import { config as loadEnv } from 'dotenv';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureTrustProxy } from '../src/common/config/trust-proxy.config.js';
import { validateEnv } from '../src/config/env.validation.js';
import { createCatalogItem, createCustomer } from './utils/sales-fixtures.js';

loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });

function buildTestConfigService(overrides: Record<string, unknown>): ConfigService {
  const validated = validateEnv({
    ...process.env,
    ...overrides,
  });
  return new ConfigService(validated);
}

async function createThrottledApp(trustProxyHops: number): Promise<NestExpressApplication> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(ConfigService)
    .useValue(buildTestConfigService({ TRUST_PROXY_HOPS: String(trustProxyHops) }))
    .overrideProvider(getOptionsToken())
    .useValue({
      throttlers: [
        { name: 'auth', ttl: 60_000, limit: 3 },
        { name: 'refresh', ttl: 60_000, limit: 5 },
      ],
    })
    .compile();

  const app = moduleFixture.createNestApplication<NestExpressApplication>();
  configureTrustProxy(app);
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.init();
  return app;
}

describe('TRUST_PROXY_HOPS rate limiting (e2e)', () => {
  describe('TRUST_PROXY_HOPS=0 (default)', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createThrottledApp(0);
    });

    afterAll(async () => {
      await app.close();
    });

    it('ignores X-Forwarded-For so a forged header cannot escape the login limit', async () => {
      const email = `proxy0-${randomUUID()}@example.com`;
      for (let i = 1; i <= 3; i += 1) {
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `198.51.100.${i}`)
          .send({ email, password: 'wrong-password' })
          .expect(401);
      }

      // A 4th attempt with yet another forged X-Forwarded-For must still be rate-limited
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '198.51.100.99')
        .send({ email, password: 'wrong-password' })
        .expect(429);
    });
  });

  describe('TRUST_PROXY_HOPS=1', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createThrottledApp(1);
    });

    afterAll(async () => {
      await app.close();
    });

    it('counts login limits per real client behind one proxy and ignores forged leftmost hops', async () => {
      const email = `proxy1-${randomUUID()}@example.com`;

      // Client A behind one proxy exhausts its 3 attempts
      for (let i = 0; i < 3; i += 1) {
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', '203.0.113.10')
          .send({ email, password: 'wrong-password' })
          .expect(401);
      }

      // Client A's 4th attempt is throttled
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ email, password: 'wrong-password' })
        .expect(429);

      // Client A prepending a forged leftmost IP is still throttled (1 hop uses rightmost IP)
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '192.0.2.77, 203.0.113.10')
        .send({ email, password: 'wrong-password' })
        .expect(429);

      // Client B behind the same proxy has its own independent counter
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.20')
        .send({ email, password: 'wrong-password' })
        .expect(401);
    });
  });
});

describe('SMTP_TIMEOUT_MS against a silent mail server (e2e)', () => {
  let silentServer: net.Server;
  const openSockets = new Set<net.Socket>();
  let app: NestExpressApplication;

  beforeAll(async () => {
    silentServer = net.createServer((socket) => {
      openSockets.add(socket);
      socket.on('close', () => openSockets.delete(socket));
      // Deliberately accept the TCP connection and stay completely silent
    });

    await new Promise<void>((resolve) => {
      silentServer.listen(0, '127.0.0.1', () => resolve());
    });
    const address = silentServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind silent SMTP server');
    }

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        buildTestConfigService({
          EMAIL_DRIVER: 'smtp',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: String(address.port),
          SMTP_SECURE: 'false',
          SMTP_TIMEOUT_MS: '500',
        }),
      )
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
    for (const socket of openSockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => silentServer.close(() => resolve()));
  });

  it('fails in time when SMTP stays silent, keeps the invoice unsent, and leaves other requests working', async () => {
    // Register owner directly (registration tolerates SMTP timeout), then mark
    // email verified in DB so invoice send passes EmailVerifiedGuard and hits SMTP.
    const email = `silent-smtp-owner-${randomUUID()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'OwnerPassword1!', fullName: 'SMTP Timeout Owner' })
      .expect(201);
    const accessToken = reg.body.accessToken as string;
    const userId = reg.body.user.id as string;

    const dataSource = app.get(DataSource);
    await dataSource.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [userId]);

    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'SMTP Timeout Org', countryCode: 'US', baseCurrency: 'USD' })
      .expect(201);

    const owner = {
      email,
      accessToken,
      userId,
      organizationId: orgRes.body.id as string,
      organizationName: 'SMTP Timeout Org',
    };

    const customer = await createCustomer(app, owner, {
      name: 'Silent SMTP Customer',
      email: `silent-smtp-${randomUUID()}@example.com`,
    });
    const item = await createCatalogItem(app, owner, { priceAmount: 25000, currencyCode: 'USD' });

    const draft = (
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

    const start = Date.now();
    const sendRes = await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${draft.id}/send`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const elapsed = Date.now() - start;

    expect(sendRes.status).toBe(500);
    // Must fail promptly via SMTP_TIMEOUT_MS=500 (well under the 10s default)
    expect(elapsed).toBeLessThan(3500);

    // Invoice stays unsent (draft)
    const afterSend = await request(app.getHttpServer())
      .get(`/api/v1/invoicing/invoices/${draft.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(afterSend.body.status).toBe('draft');
    expect(afterSend.body.sentAt).toBeNull();

    // Other requests still work cleanly
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
  });
});
