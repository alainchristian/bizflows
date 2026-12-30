import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getOptionsToken } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { hashAuthActionToken } from '../src/auth/auth-action-tokens.service.js';
import {
  FORGOT_PASSWORD_RESPONSE_MESSAGE,
  INVALID_RESET_TOKEN_MESSAGE,
} from '../src/auth/auth.service.js';
import { EMAIL_PROVIDER } from '../src/common/email/email-provider.interface.js';
import { MemoryEmailProvider } from '../src/common/email/memory-email.provider.js';
import { PlatformDataSourceService } from '../src/platform/platform-data-source.service.js';

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

async function waitForEmailTo(
  emailProvider: MemoryEmailProvider,
  to: string,
  previousCount: number,
): Promise<string> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const matches = emailProvider.sentMessages.filter((m) => m.to === to);
    if (matches.length > previousCount) {
      return matches[matches.length - 1].text;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for email to ${to}`);
}

function extractHashToken(emailText: string, path: string): string {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}#([A-Za-z0-9_-]+)`).exec(emailText);
  if (!match) {
    throw new Error(`Could not find ${path}#<token> in email text`);
  }
  return match[1];
}

describe('Password Reset & Auth Action Tokens (e2e)', () => {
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

  it('returns identical response for unknown vs known email, hashes token in DB, supersedes old tokens, handles expired/used/parallel reset, invalidates old refresh tokens, and marks email verified', async () => {
    const email = uniqueEmail('reset-user');
    const unknownEmail = uniqueEmail('nobody');

    // Register a fresh user
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'InitialPassword1!', fullName: 'Reset Tester' })
      .expect(201);

    const userId = reg.body.user.id as string;
    const oldRefreshToken = reg.body.refreshToken as string;

    // Pre-migration refresh token (no `tv` claim -> counts as version 0) must still work before reset
    const jwtService = app.get(JwtService);
    const configService = app.get(ConfigService);
    const legacyRefreshToken = await jwtService.signAsync(
      { sub: userId, email },
      {
        secret: configService.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: 3600,
      },
    );
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: legacyRefreshToken })
      .expect(200);

    // 1. Unknown email gives the exact same status and body, and sends no email
    const unknownRes = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: unknownEmail })
      .expect(200);
    expect(unknownRes.body).toEqual({ message: FORGOT_PASSWORD_RESPONSE_MESSAGE });

    // 2. Known email gives the exact same status and body, and sends email after response
    const beforeCount = emailProvider.sentMessages.filter((m) => m.to === email).length;
    const knownRes = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(knownRes.body).toEqual(unknownRes.body);

    const mail1 = await waitForEmailTo(emailProvider, email, beforeCount);
    expect(mail1).toContain('http://localhost:5173/reset-password#');
    const token1 = extractHashToken(mail1, '/reset-password');

    // Verify only SHA-256 hash is stored in DB (never raw token)
    const dataSource = app.get(DataSource);
    const tokenRows = (await dataSource.query(
      `SELECT token_hash, purpose, used_at FROM auth_action_tokens WHERE user_id = $1 AND purpose = 'password_reset'`,
      [userId],
    )) as Array<{ token_hash: string; purpose: string; used_at: Date | null }>;
    expect(tokenRows).toHaveLength(1);
    expect(tokenRows[0].token_hash).toBe(hashAuthActionToken(token1));
    expect(tokenRows[0].token_hash).not.toBe(token1);

    // 3. Issuing a second token supersedes the first
    const mail2Before = emailProvider.sentMessages.filter((m) => m.to === email).length;
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    const mail2 = await waitForEmailTo(emailProvider, email, mail2Before);
    const token2 = extractHashToken(mail2, '/reset-password');
    expect(token2).not.toBe(token1);

    // Superseded token1 gives the exact same error as an unknown token
    const supersededRes = await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: token1, password: 'NewPassword2!' })
      .expect(400);
    const invalidRes = await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: 'completely-invalid-token', password: 'NewPassword2!' })
      .expect(400);
    expect(supersededRes.body.message).toBe(INVALID_RESET_TOKEN_MESSAGE);
    expect(invalidRes.body.message).toBe(INVALID_RESET_TOKEN_MESSAGE);

    // 4. Parallel use of token2: exactly ONE succeeds (200) and ONE fails (400)
    const [p1, p2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token: token2, password: 'NewPassword2!' }),
      request(app.getHttpServer())
        .post('/api/v1/auth/reset-password')
        .send({ token: token2, password: 'OtherPassword3!' }),
    ]);
    const statuses = [p1.status, p2.status].sort();
    expect(statuses).toEqual([200, 400]);
    const winnerPassword = p1.status === 200 ? 'NewPassword2!' : 'OtherPassword3!';
    const failedBody = p1.status === 400 ? p1.body : p2.body;
    expect(failedBody.message).toBe(INVALID_RESET_TOKEN_MESSAGE);

    // 5. Reusing token2 after completion gives the same error
    const reusedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: token2, password: 'AnotherPassword4!' })
      .expect(400);
    expect(reusedRes.body.message).toBe(INVALID_RESET_TOKEN_MESSAGE);

    // 6. Expired token gives the same error
    const mail3Before = emailProvider.sentMessages.filter((m) => m.to === email).length;
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    const mail3 = await waitForEmailTo(emailProvider, email, mail3Before);
    const token3 = extractHashToken(mail3, '/reset-password');
    await dataSource.query(
      `UPDATE auth_action_tokens SET expires_at = now() - interval '5 minutes' WHERE token_hash = $1`,
      [hashAuthActionToken(token3)],
    );
    const expiredRes = await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: token3, password: 'AnotherPassword4!' })
      .expect(400);
    expect(expiredRes.body.message).toBe(INVALID_RESET_TOKEN_MESSAGE);

    // 7. Old password fails, new password succeeds, old & legacy refresh tokens are refused (401)
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'InitialPassword1!' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: winnerPassword })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: oldRefreshToken })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: legacyRefreshToken })
      .expect(401);

    // 8. Successful reset also marks email_verified_at
    const [userRow] = (await dataSource.query(
      `SELECT email_verified_at, token_version FROM users WHERE id = $1`,
      [userId],
    )) as Array<{ email_verified_at: Date | null; token_version: number }>;
    expect(userRow.email_verified_at).not.toBeNull();
    expect(userRow.token_version).toBe(1);

    // 9. Platform DB role has zero access to auth_action_tokens
    const platformDb = app.get(PlatformDataSourceService);
    await expect(
      platformDb.query(`SELECT COUNT(*) FROM auth_action_tokens`),
    ).rejects.toThrow(/permission denied/i);
  });

  it('rate limits forgot-password like login (429)', async () => {
    const throttledModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getOptionsToken())
      .useValue({
        throttlers: [
          { name: 'auth', ttl: 60_000, limit: 3 },
          { name: 'refresh', ttl: 60_000, limit: 5 },
        ],
      })
      .compile();

    const throttledApp = throttledModule.createNestApplication();
    throttledApp.setGlobalPrefix('api/v1');
    throttledApp.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await throttledApp.init();

    try {
      for (let i = 0; i < 3; i += 1) {
        await request(throttledApp.getHttpServer())
          .post('/api/v1/auth/forgot-password')
          .send({ email: uniqueEmail('throttle') })
          .expect(200);
      }
      await request(throttledApp.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .send({ email: uniqueEmail('throttle') })
        .expect(429);
    } finally {
      await throttledApp.close();
    }
  });
});
