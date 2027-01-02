import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

/**
 * A second, independent TypeORM connection pool -- deliberately NOT
 * registered through `@nestjs/typeorm`/`TypeOrmModule` alongside the
 * main one, and with no entities of its own, since it only ever runs raw
 * parametrized SQL (see jobs/overdue-invoices.service.ts). Connects as
 * `bizflow_system` (`SYSTEM_DATABASE_URL`), the one role in this codebase
 * that bypasses Row-Level Security.
 *
 * This must be injected ONLY into scheduled/background-job code, never
 * into a controller, request-scoped service, or anything else reachable
 * from an HTTP request -- see docs/architecture/scheduled-jobs.md for the
 * full rationale. There is nothing in the type system stopping a future
 * developer from injecting this into a controller; the discipline is
 * "don't", enforced by code review, the same way CLAUDE.md's tenant-
 * scoping rules already rely on convention plus RLS as the backstop
 * rather than a compiler guarantee.
 *
 * Closes in `onApplicationShutdown` (after the HTTP server and workers finish
 * in-flight work) rather than `onModuleDestroy` so a running job is not cut
 * short during SIGTERM shutdown.
 */
@Injectable()
export class SystemDataSourceService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SystemDataSourceService.name);
  private dataSource!: DataSource;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    this.dataSource = new DataSource({
      type: 'postgres',
      url: this.config.get<string>('SYSTEM_DATABASE_URL'),
    });
    await this.dataSource.initialize();
    this.logger.log('System (RLS-bypassing) database connection established');
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.dataSource?.isInitialized) {
      await this.dataSource.destroy();
    }
  }

  /** Runs `work` inside one transaction on the system connection. */
  transaction<T>(work: (query: DataSource['query']) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(async (manager) => work(manager.query.bind(manager)));
  }
}
