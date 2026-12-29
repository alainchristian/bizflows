import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { envValidationSchema } from '../config/env.validation.js';
import { PlatformUser } from './entities/platform-user.entity.js';
import { PLATFORM_JWT_AUDIENCE, PlatformAuthGuard } from './guards/platform-auth.guard.js';
import { PlatformAuditService } from './platform-audit.service.js';
import { PlatformAuthService } from './platform-auth.service.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';
import { PlatformRole } from './platform-role.enum.js';

describe('PlatformAuthService & PlatformAuthGuard', () => {
  const secret = 'unit-test-platform-jwt-secret-distinct-0123456789';
  let userRepo: { findOne: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let platformDataSource: PlatformDataSourceService;
  let platformAuditService: { record: ReturnType<typeof vi.fn> };
  let jwtService: JwtService;
  let configService: ConfigService;
  let service: PlatformAuthService;
  let guard: PlatformAuthGuard;

  beforeEach(() => {
    userRepo = {
      findOne: vi.fn(),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    platformDataSource = {
      getRepository: vi.fn().mockReturnValue(userRepo),
    } as unknown as PlatformDataSourceService;
    platformAuditService = {
      record: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    };
    jwtService = new JwtService();
    configService = new ConfigService({ PLATFORM_JWT_SECRET: secret });

    service = new PlatformAuthService(
      platformDataSource,
      platformAuditService as unknown as PlatformAuditService,
      jwtService,
      configService,
    );
    guard = new PlatformAuthGuard(jwtService, configService, platformDataSource);
  });

  it('logs in an active owner, updates last_login_at only, and records platform.login_succeeded', async () => {
    const passwordHash = await bcrypt.hash('CorrectPassword123!', 4);
    const user: PlatformUser = {
      id: 'user-1',
      email: 'owner@bizflow.example',
      passwordHash,
      fullName: 'Platform Owner',
      role: PlatformRole.OWNER,
      isActive: true,
      tokenVersion: 1,
      lastLoginAt: null,
      createdAt: new Date(),
    };
    userRepo.findOne.mockResolvedValue(user);

    const result = await service.login(
      { email: '  OWNER@BizFlow.Example ', password: 'CorrectPassword123!' },
      '127.0.0.1',
    );

    expect(result.user.email).toBe('owner@bizflow.example');
    expect(result.accessToken).toEqual(expect.any(String));
    expect(userRepo.update).toHaveBeenCalledWith(
      { id: 'user-1' },
      { lastLoginAt: expect.any(Date) },
    );
    expect(platformAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorPlatformUserId: 'user-1',
        action: 'platform.login_succeeded',
        ip: '127.0.0.1',
      }),
    );

    const verified = await jwtService.verifyAsync(result.accessToken, {
      secret,
      algorithms: ['HS256'],
      audience: PLATFORM_JWT_AUDIENCE,
    });
    expect(verified.sub).toBe('user-1');
    expect(verified.tokenVersion).toBe(1);
  });

  it('records platform.login_failed and throws 401 for wrong password or inactive user', async () => {
    const passwordHash = await bcrypt.hash('CorrectPassword123!', 4);
    userRepo.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'owner@bizflow.example',
      passwordHash,
      fullName: 'Platform Owner',
      role: PlatformRole.OWNER,
      isActive: false,
      tokenVersion: 1,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.login({ email: 'owner@bizflow.example', password: 'CorrectPassword123!' }, '10.0.0.1'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(platformAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorPlatformUserId: 'user-1',
        action: 'platform.login_failed',
        ip: '10.0.0.1',
      }),
    );
    expect(userRepo.update).not.toHaveBeenCalled();
  });

  it('PlatformAuthGuard rejects deactivated users and mismatched tokenVersion', async () => {
    const token = await jwtService.signAsync(
      { sub: 'user-1', email: 'owner@bizflow.example', role: PlatformRole.OWNER, tokenVersion: 1 },
      { secret, algorithm: 'HS256', audience: PLATFORM_JWT_AUDIENCE, expiresIn: 1800 },
    );
    const makeCtx = () =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ headers: { authorization: `Bearer ${token}` } }),
        }),
      }) as unknown as ExecutionContext;

    userRepo.findOne.mockResolvedValue({
      id: 'user-1',
      isActive: true,
      tokenVersion: 2,
    });
    await expect(guard.canActivate(makeCtx())).rejects.toBeInstanceOf(UnauthorizedException);

    userRepo.findOne.mockResolvedValue({
      id: 'user-1',
      isActive: false,
      tokenVersion: 1,
    });
    await expect(guard.canActivate(makeCtx())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('envValidationSchema rejects short or duplicate PLATFORM_JWT_SECRET', () => {
    const baseEnv = {
      DATABASE_URL: 'postgres://bizflow_app:pw@localhost:5432/bizflow',
      SYSTEM_DATABASE_URL: 'postgres://bizflow_system:pw@localhost:5432/bizflow',
      PLATFORM_DATABASE_URL: 'postgres://bizflow_platform:pw@localhost:5432/bizflow',
      REDIS_URL: 'redis://localhost:6379',
      JWT_ACCESS_SECRET: 'tenant-access-secret-0123456789abcdef',
      JWT_REFRESH_SECRET: 'tenant-refresh-secret-0123456789abcdef',
    };

    const shortResult = envValidationSchema.validate({
      ...baseEnv,
      PLATFORM_JWT_SECRET: 'too-short',
    });
    expect(shortResult.error).toBeDefined();

    const sameAsAccess = envValidationSchema.validate({
      ...baseEnv,
      PLATFORM_JWT_SECRET: baseEnv.JWT_ACCESS_SECRET,
    });
    expect(sameAsAccess.error).toBeDefined();

    const sameAsRefresh = envValidationSchema.validate({
      ...baseEnv,
      PLATFORM_JWT_SECRET: baseEnv.JWT_REFRESH_SECRET,
    });
    expect(sameAsRefresh.error).toBeDefined();

    const valid = envValidationSchema.validate({
      ...baseEnv,
      PLATFORM_JWT_SECRET: 'distinct-platform-secret-0123456789abcdef',
    });
    expect(valid.error).toBeUndefined();
  });
});
