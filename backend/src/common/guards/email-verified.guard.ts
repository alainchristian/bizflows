import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';

export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED';
export const EMAIL_NOT_VERIFIED_MESSAGE =
  'Please verify your email address before performing this action.';

/**
 * Refuses sensitive actions (accepting an invitation, sending an invoice or
 * quotation to a customer) until the signed-in user has verified their email
 * address. Runs after JwtAuthGuard and before any service logic, so no status
 * change, PDF generation, or membership creation ever occurs when refused.
 */
@Injectable()
export class EmailVerifiedGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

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

    const rows = (await this.dataSource.query(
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
