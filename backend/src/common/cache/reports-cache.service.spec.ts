import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { ReportsCacheService } from './reports-cache.service.js';

describe('ReportsCacheService', () => {
  it('builds strictly tenant-isolated keys with version and deterministic param hashes', () => {
    const hashA = ReportsCacheService.hashParams({ from: '2026-12-01', to: '2026-12-31', extra: undefined });
    const hashB = ReportsCacheService.hashParams({ to: '2026-12-31', from: '2026-12-01' });
    expect(hashA).toBe(hashB);

    const keyOrg1 = ReportsCacheService.buildKey('org-1', 1, 'overview', hashA);
    const keyOrg2 = ReportsCacheService.buildKey('org-2', 1, 'overview', hashA);
    const keyOrg1V2 = ReportsCacheService.buildKey('org-1', 2, 'overview', hashA);

    expect(keyOrg1).not.toBe(keyOrg2);
    expect(keyOrg1).not.toBe(keyOrg1V2);
    expect(keyOrg1).toContain('org-1');
    expect(keyOrg2).toContain('org-2');
  });

  it('falls back safely to null/no-op when REDIS_URL is absent', async () => {
    const config = { get: () => undefined } as unknown as ConfigService;
    const cache = new ReportsCacheService(config);

    await expect(cache.get('org-1', 'overview', { preset: 'this_month' })).resolves.toBeNull();
    await expect(
      cache.set('org-1', 'overview', { preset: 'this_month' }, { ok: true }),
    ).resolves.toBeUndefined();
    await expect(cache.invalidateOrganization('org-1')).resolves.toBeUndefined();
  });

  it('falls back safely when Redis endpoint is unreachable', async () => {
    const config = { get: () => 'redis://127.0.0.1:1' } as unknown as ConfigService;
    const cache = new ReportsCacheService(config);

    await expect(cache.get('org-1', 'overview', { preset: 'this_month' })).resolves.toBeNull();
    await expect(
      cache.set('org-1', 'overview', { preset: 'this_month' }, { ok: true }),
    ).resolves.toBeUndefined();
    await expect(cache.invalidateOrganization('org-1')).resolves.toBeUndefined();
    await cache.onModuleDestroy();
  });
});
