import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { PlatformUser } from '../entities/platform-user.entity.js';

export interface PlatformAuthenticatedRequest extends Request {
  platformUser?: PlatformUser;
}

export const CurrentPlatformUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): PlatformUser => {
    const request = context.switchToHttp().getRequest<PlatformAuthenticatedRequest>();
    if (!request.platformUser) {
      throw new Error('No platform user attached to request. Is PlatformAuthGuard applied?');
    }
    return request.platformUser;
  },
);
