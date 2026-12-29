import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportDatePreset } from './dto/report-query.dto.js';
import { buildDelta, ReportsService } from './reports.service.js';

describe('ReportsService', () => {
  let service: ReportsService;
  let reportsRepository: Record<string, ReturnType<typeof vi.fn>>;
  let organizationsService: { getCurrentOrganization: ReturnType<typeof vi.fn> };
  let tenantContext: { organizationId: string };
  let reportsCache: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    invalidateOrganization: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    reportsRepository = {
      getAvailableCurrencies: vi.fn().mockResolvedValue(['USD']),
      getRevenueSummary: vi.fn().mockResolvedValue({ subtotal: 0, taxTotal: 0, total: 0, count: 0 }),
      getCollectionsSummary: vi.fn().mockResolvedValue({
        grossReceived: 0,
        netCollected: 0,
        refundTotals: 0,
        completedCount: 0,
        refundCount: 0,
      }),
      getCreditNotesTotal: vi.fn().mockResolvedValue(0),
      getOverviewSnapshot: vi.fn().mockResolvedValue({
        outstandingReceivables: 0,
        overdueReceivables: 0,
        paidInvoicesCount: 0,
        outstandingInvoicesCount: 0,
        overdueInvoicesCount: 0,
        customerCount: 0,
      }),
      getRevenueSeries: vi.fn().mockResolvedValue([]),
      getCollectionsSeries: vi.fn().mockResolvedValue([]),
      getCustomerPerformance: vi.fn().mockResolvedValue({
        rows: [],
        total: 0,
        summary: {
          totalCustomers: 0,
          activeCustomersInPeriod: 0,
          totalInvoiced: 0,
          totalCollected: 0,
          totalOutstanding: 0,
        },
      }),
      getRecentActivity: vi.fn().mockResolvedValue([]),
    };
    organizationsService = {
      getCurrentOrganization: vi.fn().mockResolvedValue({ id: 'org-1', baseCurrency: 'USD' }),
    };
    tenantContext = { organizationId: 'org-1' };
    reportsCache = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      invalidateOrganization: vi.fn().mockResolvedValue(undefined),
    };

    service = new ReportsService(
      reportsRepository as never,
      organizationsService as never,
      tenantContext as never,
      reportsCache as never,
    );
  });

  describe('resolveWindow', () => {
    const fixedNow = new Date('2026-06-15T14:30:00.000Z'); // Monday, Q2 2026

    it('resolves all standard presets accurately in UTC', () => {
      expect(service.resolveWindow({ preset: ReportDatePreset.TODAY }, fixedNow).period).toMatchObject({
        from: '2026-06-15',
        to: '2026-06-15',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.YESTERDAY }, fixedNow).period).toMatchObject({
        from: '2026-06-14',
        to: '2026-06-14',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.THIS_WEEK }, fixedNow).period).toMatchObject({
        from: '2026-06-15',
        to: '2026-06-21',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.LAST_WEEK }, fixedNow).period).toMatchObject({
        from: '2026-06-08',
        to: '2026-06-14',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.THIS_MONTH }, fixedNow).period).toMatchObject({
        from: '2026-06-01',
        to: '2026-06-30',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.LAST_MONTH }, fixedNow).period).toMatchObject({
        from: '2026-05-01',
        to: '2026-05-31',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.THIS_QUARTER }, fixedNow).period).toMatchObject({
        from: '2026-04-01',
        to: '2026-06-30',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.LAST_QUARTER }, fixedNow).period).toMatchObject({
        from: '2026-01-01',
        to: '2026-03-31',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.THIS_YEAR }, fixedNow).period).toMatchObject({
        from: '2026-01-01',
        to: '2026-12-31',
      });
      expect(service.resolveWindow({ preset: ReportDatePreset.LAST_YEAR }, fixedNow).period).toMatchObject({
        from: '2025-01-01',
        to: '2025-12-31',
      });
    });

    it('computes an exact preceding equivalent comparison window for custom ranges', () => {
      const resolved = service.resolveWindow(
        { preset: ReportDatePreset.CUSTOM, from: '2026-06-11', to: '2026-06-20' },
        fixedNow,
      );
      expect(resolved.daysCount).toBe(10);
      expect(resolved.comparisonPeriod).toEqual({ from: '2026-06-01', to: '2026-06-10' });
      expect(resolved.fromTs).toBe('2026-06-11T00:00:00.000Z');
      expect(resolved.toExclusiveTs).toBe('2026-06-21T00:00:00.000Z');
    });

    it('rejects invalid custom ranges and conflicting filter combinations', () => {
      expect(() =>
        service.resolveWindow({ preset: ReportDatePreset.CUSTOM, from: '2026-06-20', to: '2026-06-10' }),
      ).toThrow(BadRequestException);

      expect(() =>
        service.resolveWindow({ preset: ReportDatePreset.CUSTOM, from: '2026-02-30', to: '2026-03-05' }),
      ).toThrow(BadRequestException);

      expect(() =>
        service.resolveWindow({ preset: ReportDatePreset.THIS_MONTH, from: '2026-06-01', to: '2026-06-15' }),
      ).toThrow(BadRequestException);

      expect(() =>
        service.resolveWindow({ preset: ReportDatePreset.CUSTOM, from: '2026-06-01' }),
      ).toThrow(BadRequestException);
    });
  });

  describe('buildDelta and collection rate', () => {
    it('computes period deltas cleanly including zero-previous edge case', () => {
      expect(buildDelta(15000, 10000)).toEqual({
        current: 15000,
        previous: 10000,
        deltaAmount: 5000,
        deltaPercent: 50,
      });
      expect(buildDelta(5000, 0)).toEqual({
        current: 5000,
        previous: 0,
        deltaAmount: 5000,
        deltaPercent: null,
      });
    });

    it('returns null collectionRatePercent when invoiced total is 0 and caches computed response', async () => {
      const overview = await service.getOverview({ preset: ReportDatePreset.THIS_MONTH });
      expect(overview.summary.collectionRatePercent).toBeNull();
      expect(reportsCache.set).toHaveBeenCalledTimes(1);
    });

    it('returns cached response without invoking repository when cache hits', async () => {
      const cachedPayload = { meta: { currencyCode: 'USD' }, summary: { customerCount: 42 } };
      reportsCache.get.mockResolvedValueOnce(cachedPayload);

      const result = await service.getOverview({ preset: ReportDatePreset.THIS_MONTH });
      expect(result).toBe(cachedPayload);
      expect(reportsRepository.getOverviewSnapshot).not.toHaveBeenCalled();
    });
  });
});
