import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PlatformAuthenticatedRequest } from '../decorators/current-platform-user.decorator.js';
import { PLATFORM_PERMISSIONS_KEY } from '../decorators/require-platform-permission.decorator.js';
import { PlatformPermission } from '../platform-permission.enum.js';
import { platformRoleHasPermission } from '../platform-role-permissions.js';

@Injectable()
export class PlatformPermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PlatformPermission[] | undefined>(
      PLATFORM_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<PlatformAuthenticatedRequest>();
    const user = request.platformUser;
    if (!user) {
      throw new ForbiddenException('Platform authentication is required');
    }

    for (const permission of required) {
      if (!platformRoleHasPermission(user.role, permission)) {
        throw new ForbiddenException(`Missing platform permission: ${permission}`);
      }
    }
    return true;
  }
}
