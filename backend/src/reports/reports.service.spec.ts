import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportDatePreset } from './dto/report-query.dto.js';
import { buildDelta, ReportsService } from './reports.service.js';

describe('ReportsService', () => {
  let service: ReportsService;
  let reportsRepository: Record<string, ReturnType<typeof vi.fn>>;
  let organizationsService: { getCurrentOrganization: ReturnType<typeof vi.fn> };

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

    service = new ReportsService(
      reportsRepository as never,
      organizationsService as never,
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

    it('resolves today and period bounds in ahead/behind zones, DST days, and falls back invalid zones to UTC', () => {
      // 2026-07-01 02:30 UTC: Tokyo is 2026-07-01 (UTC+9), New York is 2026-06-30 (UTC-4)
      const boundaryNow = new Date('2026-07-01T02:30:00.000Z');
      const tokyoToday = service.resolveWindow(
        { preset: ReportDatePreset.TODAY },
        boundaryNow,
        'Asia/Tokyo',
      );
      expect(tokyoToday.period).toMatchObject({
        from: '2026-07-01',
        to: '2026-07-01',
        timezone: 'Asia/Tokyo',
      });
      expect(tokyoToday.fromTs).toBe('2026-06-30T15:00:00.000Z');
      expect(tokyoToday.toExclusiveTs).toBe('2026-07-01T15:00:00.000Z');

      const nyToday = service.resolveWindow(
        { preset: ReportDatePreset.TODAY },
        boundaryNow,
        'America/New_York',
      );
      expect(nyToday.period).toMatchObject({
        from: '2026-06-30',
        to: '2026-06-30',
        timezone: 'America/New_York',
      });
      expect(nyToday.fromTs).toBe('2026-06-30T04:00:00.000Z');
      expect(nyToday.toExclusiveTs).toBe('2026-07-01T04:00:00.000Z');

      // DST spring-forward day in America/New_York (2026-03-08)
      const dstDay = service.resolveWindow(
        { preset: ReportDatePreset.CUSTOM, from: '2026-03-08', to: '2026-03-08' },
        boundaryNow,
        'America/New_York',
      );
      expect(dstDay.fromTs).toBe('2026-03-08T05:00:00.000Z');
      expect(dstDay.toExclusiveTs).toBe('2026-03-09T04:00:00.000Z');

      // Invalid timezone behaves as UTC
      const fallback = service.resolveWindow(
        { preset: ReportDatePreset.TODAY },
        boundaryNow,
        'Invalid/Zone',
      );
      expect(fallback.period).toMatchObject({
        from: '2026-07-01',
        to: '2026-07-01',
        timezone: 'UTC',
      });
      expect(service.resolveAsOfDate(undefined, boundaryNow, 'America/New_York')).toBe('2026-06-30');
      expect(service.resolveAsOfDate(undefined, boundaryNow, 'Invalid/Zone')).toBe('2026-07-01');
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

    it('returns null ratePercent when invoiced total is 0 and exposes numerator/denominator', async () => {
      const overview = await service.getOverview({ preset: ReportDatePreset.THIS_MONTH });
      expect(overview.summary.collectionRate).toEqual({
        label: 'Period Collections / Period Invoiced',
        numerator: 0,
        denominator: 0,
        ratePercent: null,
      });
    });

    it('allows collectionRate to exceed 100% when period collections include prior-period invoices', async () => {
      reportsRepository.getRevenueSummary.mockResolvedValueOnce({
        subtotal: 10000,
        taxTotal: 0,
        total: 10000,
        count: 1,
      });
      reportsRepository.getCollectionsSummary.mockResolvedValueOnce({
        grossReceived: 15000,
        netCollected: 15000,
        refundTotals: 0,
        completedCount: 2,
        refundCount: 0,
      });

      const overview = await service.getOverview({ preset: ReportDatePreset.THIS_MONTH });
      expect(overview.summary.collectionRate).toEqual({
        label: 'Period Collections / Period Invoiced',
        numerator: 15000,
        denominator: 10000,
        ratePercent: 150,
      });
    });
  });
});
