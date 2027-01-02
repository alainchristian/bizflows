import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { RedisHealthIndicator } from './redis.health.js';

const HEALTH_CHECK_TIMEOUT_MS = 2_000;

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly memory: MemoryHealthIndicator,
    private readonly db: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      async () => {
        try {
          const result = await this.memory.checkHeap('memory_heap', 500 * 1024 * 1024);
          return result.memory_heap?.status === 'up'
            ? { memory_heap: { status: 'up' } }
            : { memory_heap: { status: 'down' } };
        } catch {
          return { memory_heap: { status: 'down' } };
        }
      },
      async () => {
        try {
          const result = await this.db.pingCheck('database', {
            timeout: HEALTH_CHECK_TIMEOUT_MS,
          });
          return result.database?.status === 'up'
            ? { database: { status: 'up' } }
            : { database: { status: 'down' } };
        } catch {
          return { database: { status: 'down' } };
        }
      },
      () => this.redis.pingCheck('redis', HEALTH_CHECK_TIMEOUT_MS),
    ]);
  }
}
