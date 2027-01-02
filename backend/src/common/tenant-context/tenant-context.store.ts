import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import { EntityManager, EntityTarget, ObjectLiteral, QueryRunner, Repository } from 'typeorm';

export interface TenantContext {
  createQueryRunner: () => QueryRunner;
  queryRunner: QueryRunner | null;
  userId: string | null;
  organizationId: string | null;
  emailSeqAtRequestStart: number;
  afterCommitCallbacks: Array<() => void>;
}

/**
 * Per-request tenant context, backed by AsyncLocalStorage.
 *
 * `TenantContextMiddleware` establishes the store lazily (without acquiring a
 * database connection yet, so unknown paths, wrong HTTP methods, rate-limited
 * requests, and unauthenticated 401s never touch the connection pool).
 *
 * The first call that requires a transaction (`setUserId`, `setOrganizationId`,
 * or `ensureTransaction`) acquires a single `QueryRunner` pinned to one
 * connection for the rest of the request. Everything downstream (guards,
 * services, repositories) must run through `manager`/`getRepository`/
 * `getActiveManager()` so a request never acquires a second connection while
 * holding one.
 */
@Injectable()
export class TenantContextStore {
  private readonly als = new AsyncLocalStorage<TenantContext>();
  private emailSeq = 0;
  private readonly lastEmailedSeq = new Map<string, number>();

  run<T>(
    queryRunnerOrFactory: QueryRunner | (() => QueryRunner),
    callback: () => Promise<T>,
  ): Promise<T> {
    const isFactory = typeof queryRunnerOrFactory === 'function';
    const context: TenantContext = {
      createQueryRunner: isFactory ? queryRunnerOrFactory : () => queryRunnerOrFactory,
      queryRunner: isFactory ? null : queryRunnerOrFactory,
      userId: null,
      organizationId: null,
      emailSeqAtRequestStart: this.emailSeq,
      afterCommitCallbacks: [],
    };
    return this.als.run(context, callback);
  }

  /**
   * Clock-free in-process concurrency marker for document emails: if two
   * simultaneous `send` requests enter the same Node process together and the
   * first finishes synchronous PDF generation before the second even reads the
   * database, the second still sees `lastEmailedSeq > emailSeqAtRequestStart`
   * without ever comparing clocks.
   */
  recordDocumentEmailed(key: string): void {
    if (this.lastEmailedSeq.size > 10_000) {
      this.lastEmailedSeq.clear();
    }
    this.emailSeq += 1;
    this.lastEmailedSeq.set(key, this.emailSeq);
  }

  wasDocumentEmailedSinceRequestStart(key: string): boolean {
    const ctx = this.als.getStore();
    if (!ctx) return false;
    return (this.lastEmailedSeq.get(key) ?? 0) > ctx.emailSeqAtRequestStart;
  }

  private get context(): TenantContext {
    const context = this.als.getStore();
    if (!context) {
      throw new Error(
        'No tenant context is active for this request. Is TenantContextMiddleware applied to this route?',
      );
    }
    return context;
  }

  async ensureTransaction(): Promise<QueryRunner> {
    const ctx = this.context;
    if (ctx.queryRunner) {
      return ctx.queryRunner;
    }
    const qr = ctx.createQueryRunner();
    try {
      await qr.connect();
      await qr.startTransaction();
    } catch (error) {
      await qr.release().catch(() => {});
      throw error;
    }
    ctx.queryRunner = qr;
    return qr;
  }

  get manager(): EntityManager {
    const qr = this.context.queryRunner;
    if (!qr) {
      throw new Error(
        'No active transaction in TenantContextStore. Ensure JwtAuthGuard or ensureTransaction() ran first.',
      );
    }
    return qr.manager;
  }

  getRepository<T extends ObjectLiteral>(entity: EntityTarget<T>): Repository<T> {
    return this.manager.getRepository(entity);
  }

  get userId(): string | null {
    return this.context.userId;
  }

  get organizationId(): string | null {
    return this.context.organizationId;
  }

  async setUserId(userId: string): Promise<void> {
    await this.ensureTransaction();
    this.context.userId = userId;
    await this.manager.query('SELECT set_config($1, $2, true)', [
      'app.current_user_id',
      userId,
    ]);
  }

  async setOrganizationId(organizationId: string): Promise<void> {
    await this.ensureTransaction();
    this.context.organizationId = organizationId;
    await this.manager.query('SELECT set_config($1, $2, true)', [
      'app.current_org_id',
      organizationId,
    ]);
  }

  /**
   * Non-throwing accessor for the active request's QueryRunner (returns
   * undefined for excluded public routes or unmatched routes that never
   * opened a transaction).
   */
  getActiveQueryRunner(): QueryRunner | undefined {
    return this.als.getStore()?.queryRunner ?? undefined;
  }

  /**
   * Non-throwing accessor for the active request's transactional EntityManager.
   * Services that can be called both inside and outside a tenant transaction
   * (e.g. `UsersService`, `EmailVerifiedGuard`, `AuthActionTokensService`)
   * use this so they reuse the single pinned connection instead of taking a
   * second connection from the pool.
   */
  getActiveManager(): EntityManager | undefined {
    const qr = this.als.getStore()?.queryRunner;
    if (!qr || qr.isReleased) {
      return undefined;
    }
    return qr.manager;
  }

  /**
   * Registers a side-effect (such as dispatching a non-blocking email) to run
   * ONLY after the current request's database transaction commits. If no
   * transaction is active (e.g. routes excluded from `TenantContextMiddleware`),
   * schedules it via `setImmediate` right away.
   */
  runAfterCommit(callback: () => void): void {
    const ctx = this.als.getStore();
    if (ctx?.queryRunner?.isTransactionActive) {
      ctx.afterCommitCallbacks.push(callback);
      return;
    }
    setImmediate(callback);
  }

  drainAfterCommitCallbacks(): Array<() => void> {
    const ctx = this.als.getStore();
    if (!ctx || ctx.afterCommitCallbacks.length === 0) {
      return [];
    }
    return ctx.afterCommitCallbacks.splice(0, ctx.afterCommitCallbacks.length);
  }
}
