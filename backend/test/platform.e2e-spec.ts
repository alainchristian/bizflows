import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { PlatformDataSourceService } from './../src/platform/platform-data-source.service.js';

const execFileAsync = promisify(execFile);

function uniquePlatformEmail(): string {
  return `platform-${randomUUID()}@example.com`;
}

function getMigrationTestDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

describe('Platform Identity & Isolation (e2e)', () => {
  let app: INestApplication<App>;
  let ownerDataSource: DataSource;
  let platformDataSource: PlatformDataSourceService;
  const migrationDbUrl = getMigrationTestDatabaseUrl();

  beforeAll(async () => {
    ownerDataSource = new DataSource({
      type: 'postgres',
      url: migrationDbUrl,
    });
    await ownerDataSource.initialize();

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

    platformDataSource = app.get(PlatformDataSourceService);
  });

  afterAll(async () => {
    await app.close();
    await ownerDataSource.destroy();
  });

  async function runCreateOwnerCli(args: {
    email: string;
    name: string;
    password: string;
  }): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const scriptPath = path.resolve(
      process.cwd(),
      'src/platform/scripts/create-platform-owner.ts',
    );
    const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
    try {
      const result = await execFileAsync(
        process.execPath,
        [tsxCli, scriptPath, '--email', args.email, '--name', args.name],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            MIGRATION_DATABASE_URL: migrationDbUrl,
            PLATFORM_OWNER_PASSWORD: args.password,
          },
        },
      );
      return { stdout: result.stdout, stderr: result.stderr, exitCode: 0 };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; code?: number };
      return {
        stdout: e.stdout ?? '',
        stderr: e.stderr ?? '',
        exitCode: typeof e.code === 'number' ? e.code : 1,
      };
    }
  }

  describe('T1: Database role privilege isolation & append-only audit trigger', () => {
    it('grants bizflow_platform only least-privilege access on platform tables and revokes tenant roles', async () => {
      const tablePrivs: Array<{ grantee: string; table_name: string; privilege_type: string }> =
        await ownerDataSource.query(
          `SELECT grantee, table_name, privilege_type
           FROM information_schema.role_table_grants
           WHERE table_schema = 'public'
             AND table_name IN ('platform_users', 'platform_audit_logs')
             AND grantee IN ('bizflow_platform', 'bizflow_app', 'bizflow_system', 'PUBLIC')
           ORDER BY grantee, table_name, privilege_type`,
        );

      const platformUserTablePrivs = tablePrivs
        .filter((r) => r.grantee === 'bizflow_platform' && r.table_name === 'platform_users')
        .map((r) => r.privilege_type);
      expect(platformUserTablePrivs).toEqual(['SELECT']);

      const platformAuditTablePrivs = tablePrivs
        .filter((r) => r.grantee === 'bizflow_platform' && r.table_name === 'platform_audit_logs')
        .map((r) => r.privilege_type);
      expect(platformAuditTablePrivs).toEqual(['INSERT', 'SELECT']);

      const tenantRolePrivs = tablePrivs.filter(
        (r) => r.grantee === 'bizflow_app' || r.grantee === 'bizflow_system' || r.grantee === 'PUBLIC',
      );
      expect(tenantRolePrivs).toEqual([]);

      const columnUpdatePrivs: Array<{ column_name: string }> = await ownerDataSource.query(
        `SELECT column_name
         FROM information_schema.column_privileges
         WHERE table_schema = 'public'
           AND table_name = 'platform_users'
           AND grantee = 'bizflow_platform'
           AND privilege_type = 'UPDATE'`,
      );
      expect(columnUpdatePrivs.map((r) => r.column_name)).toEqual(['last_login_at']);
    });

    it('denies bizflow_platform SELECT on tenant business tables and sensitive user columns', async () => {
      for (const table of ['invoices', 'customers', 'payments']) {
        await expect(
          platformDataSource.query(`SELECT 1 FROM "${table}" LIMIT 1`),
        ).rejects.toThrow(/permission denied/i);
      }
      await expect(
        platformDataSource.query('SELECT password_hash FROM "users" LIMIT 1'),
      ).rejects.toThrow(/permission denied/i);
    });

    it('rejects UPDATE and DELETE on platform_audit_logs via trigger', async () => {
      const inserted: Array<{ id: string }> = await ownerDataSource.query(
        `INSERT INTO platform_audit_logs (action, entity_type, metadata)
         VALUES ('platform.trigger_test', 'system', '{}'::jsonb)
         RETURNING id`,
      );
      const id = inserted[0].id;

      await expect(
        ownerDataSource.query(
          `UPDATE platform_audit_logs SET action = 'tampered' WHERE id = $1`,
          [id],
        ),
      ).rejects.toThrow(/append-only/i);

      await expect(
        ownerDataSource.query(`DELETE FROM platform_audit_logs WHERE id = $1`, [id]),
      ).rejects.toThrow(/append-only/i);
    });
  });

  describe('T3: create-platform-owner CLI script', () => {
    it('creates an owner with audit entry, never prints password, and rejects duplicate or short passwords', async () => {
      const email = uniquePlatformEmail();
      const password = 'SuperSecretOwnerPassword!99';

      const shortRes = await runCreateOwnerCli({
        email: uniquePlatformEmail(),
        name: 'Short Pass',
        password: 'short',
      });
      expect(shortRes.exitCode).not.toBe(0);
      expect(shortRes.stderr).toMatch(/at least 12 characters/i);

      const createdRes = await runCreateOwnerCli({
        email,
        name: 'CLI Owner',
        password,
      });
      expect(createdRes.exitCode).toBe(0);
      expect(createdRes.stdout).toContain(email);
      expect(createdRes.stdout).not.toContain(password);
      expect(createdRes.stderr).not.toContain(password);

      const auditRows: Array<{ action: string }> = await ownerDataSource.query(
        `SELECT action FROM platform_audit_logs
         WHERE action = 'platform.owner_created' AND metadata->>'email' = $1`,
        [email],
      );
      expect(auditRows.length).toBe(1);

      const dupRes = await runCreateOwnerCli({
        email,
        name: 'Duplicate Owner',
        password,
      });
      expect(dupRes.exitCode).not.toBe(0);
      expect(dupRes.stderr).toMatch(/already exists/i);
    });
  });

  describe('T2: Platform auth, token isolation, revocation, audit trail, and throttling', () => {
    it('signs in an owner, returns HS256 token with aud=bizflow-platform and no refreshToken, and serves /me & /audit-logs', async () => {
      const email = uniquePlatformEmail();
      const password = 'PlatformOwnerSecret!2026';

      const cli = await runCreateOwnerCli({ email, name: 'Alice Platform', password });
      expect(cli.exitCode).toBe(0);

      // Failed login writes platform.login_failed even on 401
      await request(app.getHttpServer())
        .post('/api/v1/platform/auth/login')
        .send({ email, password: 'WrongPassword!1234' })
        .expect(401);

      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/platform/auth/login')
        .send({ email: `  ${email.toUpperCase()}  `, password })
        .expect(200);

      expect(loginRes.body.accessToken).toEqual(expect.any(String));
      expect(loginRes.body).not.toHaveProperty('refreshToken');
      expect(loginRes.body.user).toMatchObject({
        email,
        fullName: 'Alice Platform',
        role: 'owner',
      });

      const jwt = new JwtService();
      const decodedHeader = JSON.parse(
        Buffer.from(loginRes.body.accessToken.split('.')[0], 'base64url').toString('utf8'),
      ) as { alg: string };
      expect(decodedHeader.alg).toBe('HS256');
      const verified = await jwt.verifyAsync(loginRes.body.accessToken, {
        secret: process.env.PLATFORM_JWT_SECRET,
        algorithms: ['HS256'],
        audience: 'bizflow-platform',
      });
      expect(verified.aud).toBe('bizflow-platform');

      const meRes = await request(app.getHttpServer())
        .get('/api/v1/platform/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .expect(200);
      expect(meRes.body).toMatchObject({ email, fullName: 'Alice Platform', role: 'owner' });

      const logsRes = await request(app.getHttpServer())
        .get('/api/v1/platform/audit-logs?page=1&pageSize=20')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .expect(200);
      expect(Array.isArray(logsRes.body.data)).toBe(true);
      expect(logsRes.body.pagination.total).toBeGreaterThanOrEqual(2);

      const actionsForEmail = (logsRes.body.data as Array<{ action: string; metadata?: { email?: string } }>)
        .filter((row) => row.metadata?.email === email)
        .map((row) => row.action);
      expect(actionsForEmail).toContain('platform.login_succeeded');
      expect(actionsForEmail).toContain('platform.login_failed');

      // Platform token must get 401 on tenant routes
      await request(app.getHttpServer())
        .get('/api/v1/organizations/current')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .get('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .get('/api/v1/reports/overview')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .expect(401);
    });

    it('rejects tenant access and refresh tokens on all platform endpoints', async () => {
      const tenantEmail = `tenant-${randomUUID()}@example.com`;
      const regRes = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: tenantEmail, password: 'TenantPassword!123', fullName: 'Tenant User' })
        .expect(201);

      for (const token of [regRes.body.accessToken as string, regRes.body.refreshToken as string]) {
        await request(app.getHttpServer())
          .get('/api/v1/platform/auth/me')
          .set('Authorization', `Bearer ${token}`)
          .expect(401);
        await request(app.getHttpServer())
          .get('/api/v1/platform/audit-logs')
          .set('Authorization', `Bearer ${token}`)
          .expect(401);
      }
    });

    it('rejects tokens when token_version is bumped or user is deactivated', async () => {
      const email = uniquePlatformEmail();
      const password = 'RevocationSecret!2026';
      const cli = await runCreateOwnerCli({ email, name: 'Revoke Test', password });
      expect(cli.exitCode).toBe(0);

      const login1 = await request(app.getHttpServer())
        .post('/api/v1/platform/auth/login')
        .send({ email, password })
        .expect(200);

      // Bump token_version
      await ownerDataSource.query(
        'UPDATE platform_users SET token_version = token_version + 1 WHERE email = $1',
        [email],
      );
      await request(app.getHttpServer())
        .get('/api/v1/platform/auth/me')
        .set('Authorization', `Bearer ${login1.body.accessToken}`)
        .expect(401);

      // Sign in again with new token_version, then deactivate
      const login2 = await request(app.getHttpServer())
        .post('/api/v1/platform/auth/login')
        .send({ email, password })
        .expect(200);

      await ownerDataSource.query(
        'UPDATE platform_users SET is_active = false WHERE email = $1',
        [email],
      );
      await request(app.getHttpServer())
        .get('/api/v1/platform/auth/me')
        .set('Authorization', `Bearer ${login2.body.accessToken}`)
        .expect(401);
    });

    it('throttles POST /platform/auth/login with 429 when limit is exceeded', async () => {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(getOptionsToken())
        .useValue({
          throttlers: [
            { name: 'auth', ttl: 60_000, limit: 2 },
            { name: 'refresh', ttl: 60_000, limit: 60 },
          ],
        })
        .compile();

      const throttledApp = moduleFixture.createNestApplication();
      throttledApp.setGlobalPrefix('api/v1');
      throttledApp.useGlobalPipes(
        new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
      );
      await throttledApp.init();

      try {
        await request(throttledApp.getHttpServer())
          .post('/api/v1/platform/auth/login')
          .send({ email: 'nobody@example.com', password: 'wrong-password' })
          .expect(401);
        await request(throttledApp.getHttpServer())
          .post('/api/v1/platform/auth/login')
          .send({ email: 'nobody@example.com', password: 'wrong-password' })
          .expect(401);
        await request(throttledApp.getHttpServer())
          .post('/api/v1/platform/auth/login')
          .send({ email: 'nobody@example.com', password: 'wrong-password' })
          .expect(429);
      } finally {
        await throttledApp.close();
      }
    });
  });
});
