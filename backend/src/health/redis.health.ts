import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { HealthIndicatorResult } from '@nestjs/terminus';
import { Redis } from 'ioredis';

@Injectable()
export class RedisHealthIndicator {
  constructor(private readonly config: ConfigService) {}

  async pingCheck(key: string, timeoutMs = 2_000): Promise<HealthIndicatorResult> {
    const redisUrl = this.config.get<string>('REDIS_URL');
    if (!redisUrl) {
      return { [key]: { status: 'down' } };
    }

    const client = new Redis(redisUrl, {
      lazyConnect: true,
      connectTimeout: timeoutMs,
      commandTimeout: timeoutMs,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    // Prevent unhandled 'error' events from crashing the process or leaking connection info.
    client.on('error', () => undefined);

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      });

      const pingPromise = (async () => {
        await client.connect();
        const pong = await client.ping();
        if (pong !== 'PONG') {
          throw new Error('unexpected response');
        }
      })();

      await Promise.race([pingPromise, timeoutPromise]);
      return { [key]: { status: 'up' } };
    } catch {
      return { [key]: { status: 'down' } };
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
      client.disconnect(false);
    }
  }
}
