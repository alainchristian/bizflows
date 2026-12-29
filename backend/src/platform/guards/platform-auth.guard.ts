import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { PlatformAuthenticatedRequest } from '../decorators/current-platform-user.decorator.js';
import { PlatformUser } from '../entities/platform-user.entity.js';
import { PlatformDataSourceService } from '../platform-data-source.service.js';
import type { PlatformRole } from '../platform-role.enum.js';

export const PLATFORM_JWT_AUDIENCE = 'bizflow-platform';

export interface PlatformJwtPayload {
  sub: string;
  email: string;
  role: PlatformRole;
  tokenVersion: number;
}

@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly platformDataSource: PlatformDataSourceService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PlatformAuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Missing authentication token');
    }

    let payload: PlatformJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<PlatformJwtPayload>(token, {
        secret: this.configService.get<string>('PLATFORM_JWT_SECRET'),
        algorithms: ['HS256'],
        audience: PLATFORM_JWT_AUDIENCE,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired platform token');
    }

    if (!payload.sub || typeof payload.tokenVersion !== 'number') {
      throw new UnauthorizedException('Invalid platform token payload');
    }

    const user = await this.platformDataSource
      .getRepository(PlatformUser)
      .findOne({ where: { id: payload.sub } });

    if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) {
      throw new UnauthorizedException('Platform session is no longer valid');
    }

    request.platformUser = user;
    return true;
  }
}

function extractBearerToken(header?: string): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token;
}
