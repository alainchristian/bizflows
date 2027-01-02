import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, EntityTarget, ObjectLiteral, Repository } from 'typeorm';
import { PlatformAuditLog } from './entities/platform-audit-log.entity.js';
import { PlatformUser } from './entities/platform-user.entity.js';

/**
 * Dedicated PostgreSQL connection pool for the platform module, connecting as
 * the least-privilege `bizflow_platform` role (`PLATFORM_DATABASE_URL`).
 *
 * Never shared with the tenant (`DATABASE_URL` / `bizflow_app`) or background
 * job (`SYSTEM_DATABASE_URL` / `bizflow_system`) data sources.
 *
 * Closes in `onApplicationShutdown` (after the HTTP server finishes in-flight
 * requests) rather than `onModuleDestroy` so in-flight platform requests
 * complete cleanly during SIGTERM shutdown.
 */
@Injectable()
export class PlatformDataSourceService implements OnModuleInit, OnApplicationShutdown {
  private readonly dataSource: DataSource;

  constructor(configService: ConfigService) {
    this.dataSource = new DataSource({
      type: 'postgres',
      url: configService.get<string>('PLATFORM_DATABASE_URL'),
      entities: [PlatformUser, PlatformAuditLog],
      synchronize: false,
    });
  }

  async onModuleInit(): Promise<void> {
    if (!this.dataSource.isInitialized) {
      await this.dataSource.initialize();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.dataSource.isInitialized) {
      await this.dataSource.destroy();
    }
  }

  getRepository<T extends ObjectLiteral>(entity: EntityTarget<T>): Repository<T> {
    return this.dataSource.getRepository(entity);
  }

  query<T = unknown>(sql: string, params?: unknown[]): Promise<T> {
    return this.dataSource.query(sql, params) as Promise<T>;
  }

  transaction<T>(runInTransaction: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(runInTransaction);
  }
}
