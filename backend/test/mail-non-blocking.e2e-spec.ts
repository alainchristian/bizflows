import { randomUUID } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { config as loadEnv } from 'dotenv';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { validateEnv } from './../src/config/env.validation.js';
import { createCatalogItem } from './utils/sales-fixtures.js';

loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });

function buildTestConfigService(overrides: Record<string, unknown>): ConfigService {
  const validated = validateEnv({
    ...process.env,
    ...overrides,
  });
  return new ConfigService(validated);
}

/**
 * Starts a TCP server that accepts connections and stays completely silent
 * (never sends an SMTP 220 banner), simulating a hung upstream mail server.
 */
async function startSilentSmtpServer(): Promise<{
  server: Server;
  port: number;
  closeAll: () => Promise<void>;
}> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind silent SMTP server');
  }
  return {
    server,
    port: address.port,
    closeAll: async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe('Non-blocking mail & DB pool protection (INSTRUCTION-017 Part B)', () => {
  let silentSmtp: Awaited<ReturnType<typeof startSilentSmtpServer>>;
  let app: INestApplication<App>;
  let dataSource: DataSource;

  beforeAll(async () => {
    silentSmtp = await startSilentSmtpServer();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        buildTestConfigService({
          EMAIL_DRIVER: 'smtp',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: String(silentSmtp.port),
          SMTP_SECURE: 'false',
          SMTP_TIMEOUT_MS: '3500',
          DB_POOL_MAX: '4',
          EMAIL_SEND_MAX_CONCURRENT: '2',
        }),
      )
      .compile();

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
  });

  afterAll(async () => {
    await app.close();
    await silentSmtp.closeAll();
  });

  it('register, resend-verification, forgot-password, and invitation return immediately without waiting for a silent SMTP server', async () => {
    const email = `nonblock-${randomUUID()}@example.com`;
    const password = 'super-secret-password-1';

    // 1. Register returns immediately (< 2500ms, well below the 3500ms SMTP timeout)
    const regStart = Date.now();
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password, fullName: 'Fast Register' })
      .expect(201);
    expect(Date.now() - regStart).toBeLessThan(2500);
    const accessToken = regRes.body.accessToken as string;
    const userId = regRes.body.user.id as string;

    // 2. Resend verification returns immediately (< 1500ms)
    const resendStart = Date.now();
    await request(app.getHttpServer())
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(Date.now() - resendStart).toBeLessThan(1500);

    // 3. Forgot password returns identical message immediately for both known and unknown accounts
    const fpKnownStart = Date.now();
    const fpKnown = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    const fpKnownMs = Date.now() - fpKnownStart;

    const fpUnknownStart = Date.now();
    const fpUnknown = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: `unknown-${randomUUID()}@example.com` })
      .expect(200);
    const fpUnknownMs = Date.now() - fpUnknownStart;

    expect(fpKnown.body).toEqual(fpUnknown.body);
    expect(fpKnownMs).toBeLessThan(1500);
    expect(fpUnknownMs).toBeLessThan(1500);

    // 4. Invitation returns immediately (< 1500ms)
    await dataSource.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [userId]);
    await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Fast Invite Org', countryCode: 'US', baseCurrency: 'USD' })
      .expect(201);

    const invStart = Date.now();
    await request(app.getHttpServer())
      .post('/api/v1/organizations/current/invitations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ email: `invited-${randomUUID()}@example.com`, role: 'member' })
      .expect(201);
    expect(Date.now() - invStart).toBeLessThan(1500);
  });

  it('caps simultaneous document sends below DB_POOL_MAX (503 beyond limit), keeps login & reads responsive, and leaves failed drafts unsent', async () => {
    const email = `poolguard-${randomUUID()}@example.com`;
    const password = 'super-secret-password-1';

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password, fullName: 'Pool Owner' })
      .expect(201);
    const accessToken = reg.body.accessToken as string;
    const userId = reg.body.user.id as string;
    await dataSource.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [userId]);

    const orgRes = await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Pool Guard Org', countryCode: 'US', baseCurrency: 'USD' })
      .expect(201);
    const org = {
      email,
      accessToken,
      userId,
      organizationId: orgRes.body.id as string,
      organizationName: 'Pool Guard Org',
    };

    const item = await createCatalogItem(app, org, { priceAmount: 10000, currencyCode: 'USD' });
    const customer = (
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name: 'SMTP Test Client', email: 'client@example.test' })
        .expect(201)
    ).body as { id: string };

    // Create 6 draft invoices
    const invoiceIds: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const inv = (
        await request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({
            customerId: customer.id,
            currencyCode: 'USD',
            dueDate: '2028-01-01',
            items: [{ catalogItemId: item.id, quantity: 1 }],
          })
          .expect(201)
      ).body as { id: string };
      invoiceIds.push(inv.id);
    }

    // Fire 6 simultaneous sends against the silent SMTP server (limit=2, DB_POOL_MAX=4)
    const sendPromises = invoiceIds.map((id) =>
      request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${id}/send`)
        .set('Authorization', `Bearer ${accessToken}`),
    );

    // Wait 300ms so 2 sends are actively hanging on SMTP, then verify login + GET still answer fast!
    await new Promise((resolve) => setTimeout(resolve, 300));
    const probeStart = Date.now();
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/invoicing/invoices')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(Date.now() - probeStart).toBeLessThan(1500);

    const results = await Promise.all(sendPromises);
    const statuses = results.map((r) => r.status).sort((a, b) => a - b);
    // Exactly 2 requests enter SMTP (timing out -> 500) and 4 are rejected immediately with 503
    expect(statuses).toEqual([500, 500, 503, 503, 503, 503]);

    // Every single invoice must remain a draft with sentAt: null and emailedAt: null!
    for (const id of invoiceIds) {
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/invoicing/invoices/${id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(detail.body.status).toBe('draft');
      expect(detail.body.sentAt).toBeNull();
      expect(detail.body.emailedAt).toBeNull();
    }
  });
});

/**
 * Starts a local SMTP server that rejects every RCPT TO with a 550 response
 * echoing the recipient address, e.g.:
 *   550 5.1.1 <privateperson@probe.test> user unknown
 */
async function startRejectingSmtpServer(): Promise<{
  port: number;
  closeAll: () => Promise<void>;
}> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.write('220 localhost ESMTP rejecting\r\n');
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM')) {
          socket.write('250 OK\r\n');
        } else if (upper.startsWith('RCPT TO')) {
          const match = line.match(/<([^>]+)>/);
          const addr = match ? match[1] : 'unknown@probe.test';
          socket.write(`550 5.1.1 <${addr}> user unknown\r\n`);
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind rejecting SMTP server');
  }
  return {
    port: address.port,
    closeAll: async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe('SMTP rejection never logs recipient email addresses (REVIEW-017 #4)', () => {
  let rejectingSmtp: Awaited<ReturnType<typeof startRejectingSmtpServer>>;
  let app: INestApplication<App>;
  let dataSource: DataSource;

  beforeAll(async () => {
    rejectingSmtp = await startRejectingSmtpServer();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        buildTestConfigService({
          EMAIL_DRIVER: 'smtp',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: String(rejectingSmtp.port),
          SMTP_SECURE: 'false',
          SMTP_TIMEOUT_MS: '3000',
        }),
      )
      .compile();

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
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
    await rejectingSmtp.closeAll();
  });

  it('logs only error code/class and never the recipient address across auth and document send', async () => {
    const logged: string[] = [];
    const protoSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation((...args: unknown[]) => {
        logged.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(' '));
      });
    const staticSpy = vi.spyOn(Logger, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(' '));
    });

    try {
      const authTarget = `privateperson-${randomUUID()}@probe.test`;
      const docTarget = `privateclient-${randomUUID()}@probe.test`;

      // 1. Register (triggers async verification mail -> 550 rejection)
      const reg = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: authTarget, password: 'super-secret-password-1', fullName: 'Private User' })
        .expect(201);
      const accessToken = reg.body.accessToken as string;
      const userId = reg.body.user.id as string;

      // 2. Forgot password (triggers async reset mail -> 550 rejection)
      await request(app.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .send({ email: authTarget })
        .expect(200);

      // 3. Document send (fails synchronously via NestJS ExceptionsHandler -> 500)
      await dataSource.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [userId]);
      const orgRes = await request(app.getHttpServer())
        .post('/api/v1/organizations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name: 'Private Log Org', countryCode: 'US', baseCurrency: 'USD' })
        .expect(201);
      const org = {
        email: authTarget,
        accessToken,
        userId,
        organizationId: orgRes.body.id as string,
        organizationName: 'Private Log Org',
      };
      const item = await createCatalogItem(app, org, { priceAmount: 5000, currencyCode: 'USD' });
      const customer = (
        await request(app.getHttpServer())
          .post('/api/v1/crm/customers')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ name: 'Private Client', email: docTarget })
          .expect(201)
      ).body as { id: string };
      const inv = (
        await request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({
            customerId: customer.id,
            currencyCode: 'USD',
            dueDate: '2028-01-01',
            items: [{ catalogItemId: item.id, quantity: 1 }],
          })
          .expect(201)
      ).body as { id: string };

      await request(app.getHttpServer())
        .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(500);

      // Wait briefly for async auth mail logs to flush
      await new Promise((r) => setTimeout(r, 400));

      const combinedLogs = logged.join('\n');
      expect(logged.length).toBeGreaterThanOrEqual(3);
      expect(combinedLogs).toContain('EENVELOPE');
      expect(combinedLogs).not.toContain(authTarget);
      expect(combinedLogs).not.toContain(docTarget);
      expect(combinedLogs).not.toContain('user unknown');
    } finally {
      protoSpy.mockRestore();
      staticSpy.mockRestore();
    }
  });
});
