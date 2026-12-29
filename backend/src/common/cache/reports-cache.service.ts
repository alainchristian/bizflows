import { createHash } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

export const DEFAULT_REPORT_CACHE_TTL_SECONDS = 120;

/**
 * Tenant-isolated Redis/Memurai cache for reporting summaries.
 *
 * Uses a per-organization integer version key (`bizflow:reports:v:{orgId}`)
 * so mutating financial operations (`invoices`, `payments`, `credit_notes`,
 * `overdue_job`) can invalidate an organization's entire reporting cache in
 * O(1) via `INCR` without scanning keys or touching any other tenant.
 *
 * Every Redis operation fails gracefully to a cache miss / no-op if
 * Redis/Memurai is unreachable: financial correctness always takes priority
 * over caching.
 */
@Injectable()
export class ReportsCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(ReportsCacheService.name);
  private readonly client: Redis | null;

  constructor(configService: ConfigService) {
    const redisUrl = configService.get<string>('REDIS_URL');
    if (!redisUrl) {
      this.client = null;
      return;
    }

    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 500,
      commandTimeout: 500,
      enableOfflineQueue: false,
      retryStrategy: (times) => (times > 2 ? null : 200),
    });

    // Prevent unhandled error events from crashing the process when Redis is down.
    this.client.on('error', (err: Error) => {
      this.logger.warn(`ReportsCacheService Redis error (falling back to DB): ${err.message}`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      this.client.disconnect(false);
    }
  }

  static hashParams(params: Record<string, unknown>): string {
    const entries = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .sort(([a], [b]) => a.localeCompare(b));
    return createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0, 24);
  }

  static buildKey(
    organizationId: string,
    version: number,
    reportType: string,
    paramsHash: string,
  ): string {
    return `bizflow:reports:${organizationId}:v${version}:${reportType}:${paramsHash}`;
  }

  private versionKey(organizationId: string): string {
    return `bizflow:reports:v:${organizationId}`;
  }

  private async ensureConnected(): Promise<Redis | null> {
    if (!this.client) {
      return null;
    }
    if (this.client.status === 'ready') {
      return this.client;
    }
    if (this.client.status === 'wait') {
      await this.client.connect();
      return this.client;
    }
    return null;
  }

  private async getOrganizationVersion(redis: Redis, organizationId: string): Promise<number> {
    const raw = await redis.get(this.versionKey(organizationId));
    const parsed = raw ? Number.parseInt(raw, 10) : 1;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  }

  async get<T>(
    organizationId: string,
    reportType: string,
    params: Record<string, unknown>,
  ): Promise<T | null> {
    try {
      const redis = await this.ensureConnected();
      if (!redis) {
        return null;
      }
      const version = await this.getOrganizationVersion(redis, organizationId);
      const key = ReportsCacheService.buildKey(
        organizationId,
        version,
        reportType,
        ReportsCacheService.hashParams(params),
      );
      const cached = await redis.get(key);
      if (!cached) {
        return null;
      }
      return JSON.parse(cached) as T;
    } catch (error) {
      this.logger.warn(
        `Cache read bypassed for ${reportType}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  async set<T>(
    organizationId: string,
    reportType: string,
    params: Record<string, unknown>,
    value: T,
    ttlSeconds = DEFAULT_REPORT_CACHE_TTL_SECONDS,
  ): Promise<void> {
    try {
      const redis = await this.ensureConnected();
      if (!redis) {
        return;
      }
      const version = await this.getOrganizationVersion(redis, organizationId);
      const key = ReportsCacheService.buildKey(
        organizationId,
        version,
        reportType,
        ReportsCacheService.hashParams(params),
      );
      await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.warn(
        `Cache write skipped for ${reportType}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async invalidateOrganization(organizationId: string): Promise<void> {
    try {
      const redis = await this.ensureConnected();
      if (!redis) {
        return;
      }
      await redis.incr(this.versionKey(organizationId));
    } catch (error) {
      this.logger.warn(
        `Cache invalidation skipped for org ${organizationId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
