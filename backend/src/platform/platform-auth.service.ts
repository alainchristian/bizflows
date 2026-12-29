import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PlatformLoginDto } from './dto/platform-login.dto.js';
import { PlatformUser } from './entities/platform-user.entity.js';
import { PLATFORM_JWT_AUDIENCE, type PlatformJwtPayload } from './guards/platform-auth.guard.js';
import { PlatformAuditService } from './platform-audit.service.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';
import type { PlatformRole } from './platform-role.enum.js';

const PLATFORM_TOKEN_EXPIRES_IN_SECONDS = 30 * 60;
// Precomputed valid bcrypt cost-12 hash used when the email does not exist or
// the account is inactive so login response timing does not leak account state.
const DUMMY_PASSWORD_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6cY1Q7xP8b6H8J6Z6xJ8H6Z6xJ8H6Z6';

export interface PlatformUserProfile {
  id: string;
  email: string;
  fullName: string;
  role: PlatformRole;
  lastLoginAt: string | null;
}

export interface PlatformLoginResult {
  accessToken: string;
  user: PlatformUserProfile;
}

@Injectable()
export class PlatformAuthService {
  constructor(
    private readonly platformDataSource: PlatformDataSourceService,
    private readonly platformAuditService: PlatformAuditService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async login(dto: PlatformLoginDto, ip: string | null): Promise<PlatformLoginResult> {
    const email = dto.email.trim().toLowerCase();
    const userRepo = this.platformDataSource.getRepository(PlatformUser);
    const user = await userRepo.findOne({ where: { email } });

    const hashToCompare = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const passwordMatches = await bcrypt.compare(dto.password, hashToCompare);

    if (!user || !user.isActive || !passwordMatches) {
      await this.platformAuditService.record({
        actorPlatformUserId: user?.id ?? null,
        action: 'platform.login_failed',
        entityType: 'platform_user',
        entityId: user?.id ?? null,
        metadata: { email },
        ip,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    const now = new Date();
    // Column-scoped update: bizflow_platform only has UPDATE(last_login_at).
    await userRepo.update({ id: user.id }, { lastLoginAt: now });

    const payload: PlatformJwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      tokenVersion: user.tokenVersion,
    };
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: this.configService.get<string>('PLATFORM_JWT_SECRET'),
      algorithm: 'HS256',
      audience: PLATFORM_JWT_AUDIENCE,
      expiresIn: PLATFORM_TOKEN_EXPIRES_IN_SECONDS,
    });

    await this.platformAuditService.record({
      actorPlatformUserId: user.id,
      action: 'platform.login_succeeded',
      entityType: 'platform_user',
      entityId: user.id,
      metadata: { email: user.email },
      ip,
    });

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        lastLoginAt: now.toISOString(),
      },
    };
  }

  toProfile(user: PlatformUser): PlatformUserProfile {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    };
  }
}
