import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { TenantContextStore } from './tenant-context.store.js';

/**
 * Establishes `TenantContextStore` for the request without eagerly acquiring a
 * database connection. A single `QueryRunner` transaction is opened lazily on
 * first use (typically in `JwtAuthGuard`), so unknown paths (404), wrong HTTP
 * methods, rate-limited requests (429), and invalid-token 401s never take a
 * connection from the pool.
 *
 * Normal commit/rollback happens in `TenantTransactionInterceptor` and
 * `TenantTransactionExceptionFilter` before the response reaches the client.
 * As a final safety net, a `finish` listener rolls back and releases any
 * transaction still open after the HTTP response has completely finished (never
 * while a handler is still executing).
 */
@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger(TenantContextMiddleware.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly tenantContext: TenantContextStore,
  ) {}

  async use(_req: Request, res: Response, next: NextFunction): Promise<void> {
    await this.tenantContext.run(
      () => this.dataSource.createQueryRunner(),
      async () => {
        res.once('finish', () => {
          const qr = this.tenantContext.getActiveQueryRunner();
          if (qr && !qr.isReleased) {
            void (async () => {
              try {
                if (qr.isTransactionActive) {
                  await qr.rollbackTransaction();
                }
              } catch (err) {
                this.logger.error('Failed to rollback leaked request transaction', err);
              } finally {
                if (!qr.isReleased) {
                  await qr.release().catch(() => {});
                }
              }
            })();
          }
        });
        next();
      },
    );
  }
}
