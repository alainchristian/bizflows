import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantContextStore } from '../tenant-context/tenant-context.store.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';

export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED';
export const EMAIL_NOT_VERIFIED_MESSAGE =
  'Please verify your email address before performing this action.';

/**
 * Refuses sensitive actions (accepting an invitation, sending an invoice or
 * quotation to a customer) until the signed-in user has verified their email
 * address. Reuses the active request's transactional connection from
 * `TenantContextStore` so it never acquires a second pooled connection.
 */
@Injectable()
export class EmailVerifiedGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tenantContext: TenantContextStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.user?.sub;
    if (!userId) {
      throw new ForbiddenException({
        statusCode: 403,
        code: EMAIL_NOT_VERIFIED_CODE,
        message: EMAIL_NOT_VERIFIED_MESSAGE,
      });
    }

    const manager = this.tenantContext.getActiveManager() ?? this.dataSource.manager;
    const rows = (await manager.query(
      `SELECT "email_verified_at" FROM "users" WHERE "id" = $1`,
      [userId],
    )) as Array<{ email_verified_at: Date | null }>;

    if (!rows[0]?.email_verified_at) {
      throw new ForbiddenException({
        statusCode: 403,
        code: EMAIL_NOT_VERIFIED_CODE,
        message: EMAIL_NOT_VERIFIED_MESSAGE,
      });
    }

    return true;
  }
}
