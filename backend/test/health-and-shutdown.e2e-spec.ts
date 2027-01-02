import { randomUUID } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import { config as loadEnv } from 'dotenv';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { SystemDataSourceService } from '../src/common/database/system-data-source.service.js';
import { validateEnv } from '../src/config/env.validation.js';
import { CustomersService } from '../src/crm/customers.service.js';
import { HealthModule } from '../src/health/health.module.js';
import { RedisHealthIndicator } from '../src/health/redis.health.js';
import { PlatformDataSourceService } from '../src/platform/platform-data-source.service.js';
import { createOrganizationWithOwner } from './utils/tenant-fixtures.js';

loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });

function buildTestConfigService(overrides: Record<string, unknown>): ConfigService {
  const validated = validateEnv({
    ...process.env,
    ...overrides,
  });
  return new ConfigService(validated);
}

describe('Health check & graceful shutdown (INSTRUCTION-017 Part C)', () => {
  describe('Healthy app & graceful shutdown', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      const moduleFixture = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      app = moduleFixture.createNestApplication();
      app.enableShutdownHooks();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(
        new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
      );
      await app.init();
      await app.listen(0);
    });

    afterAll(async () => {
      if (app) {
        await app.close();
      }
    });

    it('returns 200 with database, redis, and memory_heap up', async () => {
      const start = Date.now();
      const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
      expect(Date.now() - start).toBeLessThan(3000);
      expect(res.body.status).toBe('ok');
      expect(res.body.info.database).toEqual({ status: 'up' });
      expect(res.body.info.redis).toEqual({ status: 'up' });
      expect(res.body.info.memory_heap).toEqual({ status: 'up' });
    });

    it('finishes in-flight tenant and platform DB requests with 200 during shutdown before closing pools', async () => {
      const mainDs = app.get(DataSource);
      const systemDsService = app.get(SystemDataSourceService);
      const platformDsService = app.get(PlatformDataSourceService);
      const customersService = app.get(CustomersService);

      // Prepare a tenant user + org and a platform user
      const owner = await createOrganizationWithOwner(app);
      const adminDb = new DataSource({
        type: 'postgres',
        url:
          process.env.CI && process.env.MIGRATION_DATABASE_URL
            ? process.env.MIGRATION_DATABASE_URL
            : 'postgres://bizflow:bizflow@localhost:5432/bizflow_test',
        logging: false,
      });
      await adminDb.initialize();
      const platEmail = `shutdown-plat-${randomUUID()}@platform.test`;
      const platPass = 'PlatformShutdown123!';
      const hash = await bcrypt.hash(platPass, 10);
      const inserted: Array<{ id: string }> = await adminDb.query(
        `INSERT INTO platform_users (email, password_hash, full_name, role, is_active, token_version)
         VALUES ($1, $2, 'Shutdown Owner', 'owner', true, 1)
         RETURNING id`,
        [platEmail, hash],
      );
      expect(inserted[0].id).toBeDefined();

      try {
        const platLogin = await request(app.getHttpServer())
          .post('/api/v1/platform/auth/login')
          .send({ email: platEmail, password: platPass })
          .expect(200);
        const platToken = platLogin.body.accessToken as string;

        // Pause both handlers briefly before they execute their DB queries so
        // shutdown (app.close()) begins while both requests are mid-flight.
        const origPlatQuery = platformDsService.query.bind(platformDsService);
        let delayedPlatOnce = false;
        vi.spyOn(platformDsService, 'query').mockImplementation(async (sql, params) => {
          if (!delayedPlatOnce) {
            delayedPlatOnce = true;
            await new Promise((r) => setTimeout(r, 250));
          }
          return origPlatQuery(sql, params);
        });

        const origList = customersService.list.bind(customersService);
        vi.spyOn(customersService, 'list').mockImplementation(async () => {
          await new Promise((r) => setTimeout(r, 250));
          return origList();
        });

        const tenantReq = request(app.getHttpServer())
          .get('/api/v1/crm/customers')
          .set('Authorization', `Bearer ${owner.accessToken}`);
        const platformReq = request(app.getHttpServer())
          .get('/api/v1/platform/overview')
          .set('Authorization', `Bearer ${platToken}`);

        // Trigger both requests simultaneously, wait 60ms so both are actively
        // in-flight, then initiate graceful shutdown.
        const bothResponsesPromise = Promise.all([tenantReq, platformReq]);
        await new Promise((r) => setTimeout(r, 60));

        expect(mainDs.isInitialized).toBe(true);
        const closePromise = app.close();

        const [tenantRes, platformRes] = await bothResponsesPromise;
        await closePromise;

        expect(tenantRes.status).toBe(200);
        expect(platformRes.status).toBe(200);
        expect(mainDs.isInitialized).toBe(false);
        await expect(systemDsService.onApplicationShutdown()).resolves.toBeUndefined();
        await expect(platformDsService.onApplicationShutdown()).resolves.toBeUndefined();

        // Mark closed so afterAll does not double-close
        app = undefined as unknown as INestApplication<App>;
      } finally {
        await adminDb.destroy();
      }
    });
  });

  describe('Unreachable Redis or DB fails fast with zero connection details', () => {
    let silentServer: Server;
    let silentPort: number;
    const sockets = new Set<Socket>();

    beforeAll(async () => {
      silentServer = createServer((socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
      });
      await new Promise<void>((resolve) => silentServer.listen(0, '127.0.0.1', resolve));
      const addr = silentServer.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to bind silent server');
      }
      silentPort = addr.port;
    });

    afterAll(async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => silentServer.close(() => resolve()));
    });

    it('returns 503 within a few seconds when Redis hangs and leaks no connection details', async () => {
      const secretRedisUrl = `redis://:super-secret-redis-pass@127.0.0.1:${silentPort}`;
      const moduleFixture = await Test.createTestingModule({
        imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), HealthModule],
      })
        .overrideProvider(ConfigService)
        .useValue(buildTestConfigService({ REDIS_URL: secretRedisUrl }))
        .overrideProvider(TypeOrmHealthIndicator)
        .useValue({ pingCheck: vi.fn().mockResolvedValue({ database: { status: 'up' } }) })
        .compile();

      const app = moduleFixture.createNestApplication();
      app.setGlobalPrefix('api/v1');
      await app.init();

      try {
        const start = Date.now();
        const res = await request(app.getHttpServer()).get('/api/v1/health').expect(503);
        const elapsed = Date.now() - start;
        expect(elapsed).toBeLessThan(4000);

        const bodyText = JSON.stringify(res.body);
        expect(res.body.status).toBe('error');
        expect(res.body.error).toEqual({ redis: { status: 'down' } });
        expect(bodyText).not.toContain('127.0.0.1');
        expect(bodyText).not.toContain(String(silentPort));
        expect(bodyText).not.toContain('super-secret-redis-pass');
        expect(bodyText).not.toContain('redis://');
      } finally {
        await app.close();
      }
    });

    it('returns 503 when DB is unreachable and leaks no host, port, or credentials', async () => {
      const moduleFixture = await Test.createTestingModule({
        imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), HealthModule],
      })
        .overrideProvider(ConfigService)
        .useValue(buildTestConfigService({}))
        .overrideProvider(TypeOrmHealthIndicator)
        .useValue({
          pingCheck: vi.fn().mockResolvedValue({
            database: {
              status: 'down',
              message: 'connect ECONNREFUSED 10.20.30.40:5432 user=bizflow_app password=leakme',
            },
          }),
        })
        .overrideProvider(RedisHealthIndicator)
        .useValue({ pingCheck: vi.fn().mockResolvedValue({ redis: { status: 'up' } }) })
        .compile();

      const app = moduleFixture.createNestApplication();
      app.setGlobalPrefix('api/v1');
      await app.init();

      try {
        const res = await request(app.getHttpServer()).get('/api/v1/health').expect(503);
        const bodyText = JSON.stringify(res.body);
        expect(res.body.status).toBe('error');
        expect(res.body.error).toEqual({ database: { status: 'down' } });
        expect(bodyText).not.toContain('10.20.30.40');
        expect(bodyText).not.toContain('5432');
        expect(bodyText).not.toContain('ECONNREFUSED');
        expect(bodyText).not.toContain('bizflow_app');
        expect(bodyText).not.toContain('leakme');
      } finally {
        await app.close();
      }
    });
  });
});
