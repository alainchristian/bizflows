import { createServer, type Server, type Socket } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { Test } from '@nestjs/testing';
import { config as loadEnv } from 'dotenv';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { SystemDataSourceService } from '../src/common/database/system-data-source.service.js';
import { validateEnv } from '../src/config/env.validation.js';
import { HealthModule } from '../src/health/health.module.js';
import { RedisHealthIndicator } from '../src/health/redis.health.js';
import { PlatformDataSourceService } from '../src/platform/platform-data-source.service.js';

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
      await app.init();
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

    it('closes DB pools cleanly on app.close() (graceful shutdown)', async () => {
      const mainDs = app.get(DataSource);
      const systemDsService = app.get(SystemDataSourceService);
      const platformDsService = app.get(PlatformDataSourceService);

      expect(mainDs.isInitialized).toBe(true);
      await app.close();
      expect(mainDs.isInitialized).toBe(false);
      // Verify system & platform services destroyed without throwing if called again
      await expect(systemDsService.onModuleDestroy()).resolves.toBeUndefined();
      await expect(platformDsService.onModuleDestroy()).resolves.toBeUndefined();
      // Mark closed so afterAll does not double-close
      app = undefined as unknown as INestApplication<App>;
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
