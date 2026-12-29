import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ReportsCacheService } from '../common/cache/reports-cache.service.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import {
  CustomerSortBy,
  ReportDatePreset,
  ReportGroupBy,
  ReportQueryDto,
  SortDirection,
} from './dto/report-query.dto.js';
import { ReportsRepository } from './repositories/reports.repository.js';
import type {
  AgingBucketKey,
  AgingBucketRow,
  CollectionsReportResponse,
  ComparisonWindow,
  CustomerPerformanceReportResponse,
  DateRangeWindow,
  OverviewReportResponse,
  PaginationMeta,
  PeriodDelta,
  ReceivablesAgingReportResponse,
  ReceivablesReportResponse,
  ReportMeta,
  RevenueReportResponse,
  TaxReportResponse,
} from './types/report-responses.types.js';

const MAX_RANGE_DAYS = 366 * 5;
const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 25;

const AGING_BUCKETS: { key: AgingBucketKey; label: string }[] = [
  { key: 'not_yet_due', label: 'Not yet due' },
  { key: 'days_1_30', label: '1–30 days overdue' },
  { key: 'days_31_60', label: '31–60 days overdue' },
  { key: 'days_61_90', label: '61–90 days overdue' },
  { key: 'days_90_plus', label: '90+ days overdue' },
];

export const TAX_MANAGEMENT_DISCLAIMER =
  'Management tax summary based on historical issued-invoice tax snapshots. ' +
  'Not an official statutory tax return: excludes input/purchase VAT, credit-note tax adjustments, ' +
  'and jurisdiction-specific cash-basis filing rules.';

@Injectable()
export class ReportsService {
  constructor(
    private readonly reportsRepository: ReportsRepository,
    private readonly organizationsService: OrganizationsService,
    private readonly tenantContext: TenantContextStore,
    @Optional() private readonly reportsCache?: ReportsCacheService,
  ) {}

  async getOverview(query: ReportQueryDto): Promise<OverviewReportResponse> {
    const resolved = this.resolveWindow(query);
    const asOfDate = this.resolveAsOfDate(query.asOf);
    const groupBy = query.groupBy ?? defaultGroupBy(resolved.daysCount);

    return this.cached('overview', { ...resolved.cacheKey, asOfDate, groupBy, currencyCode: query.currencyCode }, async () => {
      const { currencyCode, availableCurrencies } = await this.resolveCurrency(query.currencyCode);
      const currentRev = await this.reportsRepository.getRevenueSummary(currencyCode, resolved.fromTs, resolved.toExclusiveTs, {});
      const prevRev = await this.reportsRepository.getRevenueSummary(currencyCode, resolved.prevFromTs, resolved.prevToExclusiveTs, {});
      const currentCol = await this.reportsRepository.getCollectionsSummary(currencyCode, resolved.fromTs, resolved.toExclusiveTs, {});
      const prevCol = await this.reportsRepository.getCollectionsSummary(currencyCode, resolved.prevFromTs, resolved.prevToExclusiveTs, {});
      const creditNotesMemo = await this.reportsRepository.getCreditNotesTotal(currencyCode, resolved.fromTs, resolved.toExclusiveTs);
      const snapshot = await this.reportsRepository.getOverviewSnapshot(currencyCode, asOfDate);
      const revenueSeries = await this.reportsRepository.getRevenueSeries(currencyCode, resolved.fromTs, resolved.toExclusiveTs, groupBy, {});
      const collectionsSeries = await this.reportsRepository.getCollectionsSeries(currencyCode, resolved.fromTs, resolved.toExclusiveTs, groupBy, {});
      const topCustomers = await this.reportsRepository.getCustomerPerformance(
        currencyCode,
        resolved.fromTs,
        resolved.toExclusiveTs,
        asOfDate,
        {},
        CustomerSortBy.TOTAL_INVOICED,
        SortDirection.DESC,
        1,
        5,
      );
      const recentActivity = await this.reportsRepository.getRecentActivity(currencyCode, 10);

      const collectionRatePercent =
        currentRev.total > 0
          ? Math.round((currentCol.netCollected / currentRev.total) * 10000) / 100
          : null;

      return {
        meta: this.buildMeta(currencyCode, availableCurrencies, resolved.period, resolved.comparisonPeriod),
        summary: {
          totalInvoiced: buildDelta(currentRev.total, prevRev.total),
          totalCollected: buildDelta(currentCol.netCollected, prevCol.netCollected),
          outstandingReceivables: snapshot.outstandingReceivables,
          overdueReceivables: snapshot.overdueReceivables,
          creditNotesIssuedMemo: creditNotesMemo,
          invoicesIssuedCount: currentRev.count,
          paidInvoicesCount: snapshot.paidInvoicesCount,
          outstandingInvoicesCount: snapshot.outstandingInvoicesCount,
          overdueInvoicesCount: snapshot.overdueInvoicesCount,
          customerCount: snapshot.customerCount,
          collectionRatePercent,
        },
        series: {
          groupBy,
          revenue: revenueSeries,
          collections: collectionsSeries,
        },
        topCustomers: topCustomers.rows.map((c) => ({
          customerId: c.customerId,
          customerName: c.customerName,
          totalInvoiced: c.totalInvoiced,
          totalCollected: c.totalCollected,
          outstandingBalance: c.outstandingBalance,
          invoiceCount: c.invoiceCount,
        })),
        recentActivity,
      };
    });
  }

  async getRevenue(query: ReportQueryDto): Promise<RevenueReportResponse> {
    const resolved = this.resolveWindow(query);
    const groupBy = query.groupBy ?? defaultGroupBy(resolved.daysCount);
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const filters = {
      customerId: query.customerId,
      status: query.status,
      taxRuleId: query.taxRuleId,
    };

    return this.cached(
      'revenue',
      { ...resolved.cacheKey, groupBy, page, pageSize, currencyCode: query.currencyCode, ...filters },
      async () => {
        const { currencyCode, availableCurrencies } = await this.resolveCurrency(query.currencyCode);
        const currentRev = await this.reportsRepository.getRevenueSummary(currencyCode, resolved.fromTs, resolved.toExclusiveTs, filters);
        const prevRev = await this.reportsRepository.getRevenueSummary(currencyCode, resolved.prevFromTs, resolved.prevToExclusiveTs, filters);
        const collectedSummary = await this.reportsRepository.getCollectionsSummary(currencyCode, resolved.fromTs, resolved.toExclusiveTs, {
          customerId: filters.customerId,
        });
        const creditNotesMemo = await this.reportsRepository.getCreditNotesTotal(currencyCode, resolved.fromTs, resolved.toExclusiveTs);
        const series = await this.reportsRepository.getRevenueSeries(currencyCode, resolved.fromTs, resolved.toExclusiveTs, groupBy, filters);
        const byCustomer = await this.reportsRepository.getRevenueByCustomer(currencyCode, resolved.fromTs, resolved.toExclusiveTs, filters);
        const byTaxCategory = await this.reportsRepository.getTaxBreakdown(currencyCode, resolved.fromTs, resolved.toExclusiveTs, {
          customerId: filters.customerId,
          taxRuleId: filters.taxRuleId,
        });
        const paged = await this.reportsRepository.getRevenueByInvoice(
          currencyCode,
          resolved.fromTs,
          resolved.toExclusiveTs,
          filters,
          page,
          pageSize,
        );

        return {
          meta: this.buildMeta(currencyCode, availableCurrencies, resolved.period, resolved.comparisonPeriod),
          summary: {
            invoicedTotal: buildDelta(currentRev.total, prevRev.total),
            invoicedSubtotal: currentRev.subtotal,
            invoicedTax: currentRev.taxTotal,
            invoiceCount: currentRev.count,
            collectedInPeriod: collectedSummary.netCollected,
            creditNotesMemo,
          },
          series: { groupBy, points: series },
          breakdowns: { byCustomer, byTaxCategory },
          items: {
            data: paged.rows,
            pagination: buildPagination(page, pageSize, paged.total),
          },
        };
      },
    );
  }

  async getCollections(query: ReportQueryDto): Promise<CollectionsReportResponse> {
    const resolved = this.resolveWindow(query);
    const groupBy = query.groupBy ?? defaultGroupBy(resolved.daysCount);
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const filters = {
      customerId: query.customerId,
      method: query.method,
    };

    return this.cached(
      'collections',
      { ...resolved.cacheKey, groupBy, page, pageSize, currencyCode: query.currencyCode, ...filters },
      async () => {
        const { currencyCode, availableCurrencies } = await this.resolveCurrency(query.currencyCode);
        const currentCol = await this.reportsRepository.getCollectionsSummary(currencyCode, resolved.fromTs, resolved.toExclusiveTs, filters);
        const prevCol = await this.reportsRepository.getCollectionsSummary(currencyCode, resolved.prevFromTs, resolved.prevToExclusiveTs, filters);
        const series = await this.reportsRepository.getCollectionsSeries(currencyCode, resolved.fromTs, resolved.toExclusiveTs, groupBy, filters);
        const byMethod = await this.reportsRepository.getCollectionsByMethod(currencyCode, resolved.fromTs, resolved.toExclusiveTs, filters);
        const byCustomer = await this.reportsRepository.getCollectionsByCustomer(currencyCode, resolved.fromTs, resolved.toExclusiveTs, filters);
        const paged = await this.reportsRepository.getCollectionsTransactions(
          currencyCode,
          resolved.fromTs,
          resolved.toExclusiveTs,
          filters,
          page,
          pageSize,
        );

        return {
          meta: this.buildMeta(currencyCode, availableCurrencies, resolved.period, resolved.comparisonPeriod),
          summary: {
            netCollections: buildDelta(currentCol.netCollected, prevCol.netCollected),
            grossPaymentsReceived: currentCol.grossReceived,
            refundTotals: currentCol.refundTotals,
            completedTransactionCount: currentCol.completedCount,
            refundCount: currentCol.refundCount,
          },
          series: { groupBy, points: series },
          breakdowns: { byMethod, byCustomer },
          items: {
            data: paged.rows,
            pagination: buildPagination(page, pageSize, paged.total),
          },
        };
      },
    );
  }

  async getReceivables(query: ReportQueryDto): Promise<ReceivablesReportResponse> {
    const asOfDate = this.resolveAsOfDate(query.asOf);
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const filters = { customerId: query.customerId, status: query.status };

    return this.cached(
      'receivables',
      { asOfDate, page, pageSize, currencyCode: query.currencyCode, ...filters },
      async () => {
        const { currencyCode, availableCurrencies } = await this.resolveCurrency(query.currencyCode);
        const agg = await this.reportsRepository.getReceivablesAggregates(currencyCode, asOfDate, filters);
        const paged = await this.reportsRepository.getReceivablesInvoices(currencyCode, asOfDate, filters, page, pageSize);

        return {
          meta: {
            currencyCode,
            availableCurrencies,
            asOfDate,
            generatedAt: new Date().toISOString(),
          },
          summary: {
            totalOutstanding: agg.totalOutstanding,
            overdueBalance: agg.overdueBalance,
            notYetDueBalance: agg.notYetDueBalance,
            outstandingInvoiceCount: agg.outstandingInvoiceCount,
            overdueInvoiceCount: agg.overdueInvoiceCount,
          },
          breakdowns: {
            byStatus: agg.byStatus,
            byCustomer: agg.byCustomer,
          },
          items: {
            data: paged.rows,
            pagination: buildPagination(page, pageSize, paged.total),
          },
        };
      },
    );
  }

  async getReceivablesAging(query: ReportQueryDto): Promise<ReceivablesAgingReportResponse> {
    const asOfDate = this.resolveAsOfDate(query.asOf);
    const filters = { customerId: query.customerId, status: query.status };

    return this.cached(
      'receivables_aging',
      { asOfDate, currencyCode: query.currencyCode, ...filters },
      async () => {
        const { currencyCode, availableCurrencies } = await this.resolveCurrency(query.currencyCode);
        const agg = await this.reportsRepository.getReceivablesAggregates(currencyCode, asOfDate, filters);
        const bucketMap = new Map(agg.byBucket.map((b) => [b.bucket, b]));

        const buckets: AgingBucketRow[] = AGING_BUCKETS.map(({ key, label }) => {
          const found = bucketMap.get(key);
          const outstandingAmount = found?.outstandingAmount ?? 0;
          return {
            bucket: key,
            label,
            invoiceCount: found?.invoiceCount ?? 0,
            outstandingAmount,
            sharePercent:
              agg.totalOutstanding > 0
                ? Math.round((outstandingAmount / agg.totalOutstanding) * 10000) / 100
                : 0,
          };
        });

        return {
          meta: {
            currencyCode,
            availableCurrencies,
            asOfDate,
            generatedAt: new Date().toISOString(),
          },
          summary: {
            totalOutstanding: agg.totalOutstanding,
            overdueBalance: agg.overdueBalance,
            outstandingInvoiceCount: agg.outstandingInvoiceCount,
          },
          buckets,
          byCustomer: agg.byCustomer,
        };
      },
    );
  }

  async getCustomerPerformance(query: ReportQueryDto): Promise<CustomerPerformanceReportResponse> {
    const resolved = this.resolveWindow(query);
    const asOfDate = this.resolveAsOfDate(query.asOf);
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const sortBy = query.sortBy ?? CustomerSortBy.TOTAL_INVOICED;
    const sortDir = query.sortDir ?? SortDirection.DESC;
    const filters = { search: query.search, customerId: query.customerId };

    return this.cached(
      'customers',
      { ...resolved.cacheKey, asOfDate, page, pageSize, sortBy, sortDir, currencyCode: query.currencyCode, ...filters },
      async () => {
        const { currencyCode, availableCurrencies } = await this.resolveCurrency(query.currencyCode);
        const result = await this.reportsRepository.getCustomerPerformance(
          currencyCode,
          resolved.fromTs,
          resolved.toExclusiveTs,
          asOfDate,
          filters,
          sortBy,
          sortDir,
          page,
          pageSize,
        );

        return {
          meta: this.buildMeta(currencyCode, availableCurrencies, resolved.period, resolved.comparisonPeriod),
          summary: result.summary,
          items: {
            data: result.rows,
            pagination: buildPagination(page, pageSize, result.total),
          },
        };
      },
    );
  }

  async getTaxes(query: ReportQueryDto): Promise<TaxReportResponse> {
    const resolved = this.resolveWindow(query);
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const filters = { customerId: query.customerId, taxRuleId: query.taxRuleId };

    return this.cached(
      'taxes',
      { ...resolved.cacheKey, page, pageSize, currencyCode: query.currencyCode, ...filters },
      async () => {
        const { currencyCode, availableCurrencies } = await this.resolveCurrency(query.currencyCode);
        const byTaxCategory = await this.reportsRepository.getTaxBreakdown(currencyCode, resolved.fromTs, resolved.toExclusiveTs, filters);
        const paged = await this.reportsRepository.getTaxByInvoice(
          currencyCode,
          resolved.fromTs,
          resolved.toExclusiveTs,
          filters,
          page,
          pageSize,
        );

        const taxableAmount = byTaxCategory.reduce((s, r) => s + r.taxableAmount, 0);
        const taxAmount = byTaxCategory.reduce((s, r) => s + r.taxAmount, 0);
        const grossAmount = byTaxCategory.reduce((s, r) => s + r.grossAmount, 0);

        return {
          meta: this.buildMeta(currencyCode, availableCurrencies, resolved.period, resolved.comparisonPeriod),
          disclaimer: TAX_MANAGEMENT_DISCLAIMER,
          summary: {
            taxableAmount,
            taxAmount,
            grossAmount,
            invoiceCount: paged.total,
          },
          breakdowns: { byTaxCategory },
          items: {
            data: paged.rows,
            pagination: buildPagination(page, pageSize, paged.total),
          },
        };
      },
    );
  }

  private async cached<T>(
    reportType: string,
    params: Record<string, unknown>,
    compute: () => Promise<T>,
  ): Promise<T> {
    const orgId = this.tenantContext.organizationId;
    if (orgId && this.reportsCache) {
      const hit = await this.reportsCache.get<T>(orgId, reportType, params);
      if (hit !== null) {
        return hit;
      }
    }
    const result = await compute();
    if (orgId && this.reportsCache) {
      await this.reportsCache.set(orgId, reportType, params, result);
    }
    return result;
  }

  private async resolveCurrency(requested?: string): Promise<{
    currencyCode: string;
    availableCurrencies: string[];
  }> {
    const org = await this.organizationsService.getCurrentOrganization();
    const available = await this.reportsRepository.getAvailableCurrencies();
    const currencyCode = requested ?? org.baseCurrency;
    const merged = Array.from(new Set([org.baseCurrency, ...available, currencyCode])).sort();
    return { currencyCode, availableCurrencies: merged };
  }

  private buildMeta(
    currencyCode: string,
    availableCurrencies: string[],
    period: DateRangeWindow,
    comparisonPeriod: ComparisonWindow,
  ): ReportMeta {
    return {
      currencyCode,
      availableCurrencies,
      period,
      comparisonPeriod,
      generatedAt: new Date().toISOString(),
    };
  }

  resolveAsOfDate(asOf?: string, now = new Date()): string {
    if (!asOf) {
      return toUtcDateString(now);
    }
    parseStrictUtcDate(asOf, 'asOf');
    return asOf;
  }

  resolveWindow(
    query: Pick<ReportQueryDto, 'preset' | 'from' | 'to'>,
    now = new Date(),
  ): {
    period: DateRangeWindow;
    comparisonPeriod: ComparisonWindow;
    fromTs: string;
    toExclusiveTs: string;
    prevFromTs: string;
    prevToExclusiveTs: string;
    daysCount: number;
    cacheKey: Record<string, string>;
  } {
    const hasCustomBounds = Boolean(query.from || query.to);
    const preset =
      query.preset ?? (hasCustomBounds ? ReportDatePreset.CUSTOM : ReportDatePreset.THIS_MONTH);

    if (preset !== ReportDatePreset.CUSTOM && hasCustomBounds) {
      throw new BadRequestException(
        'Do not supply from/to dates when using a non-custom date preset',
      );
    }

    let fromDate: Date;
    let toDate: Date;

    if (preset === ReportDatePreset.CUSTOM) {
      if (!query.from || !query.to) {
        throw new BadRequestException('Both "from" and "to" dates are required for custom ranges');
      }
      fromDate = parseStrictUtcDate(query.from, 'from');
      toDate = parseStrictUtcDate(query.to, 'to');
      if (fromDate.getTime() > toDate.getTime()) {
        throw new BadRequestException('"from" date must be on or before "to" date');
      }
    } else {
      ({ fromDate, toDate } = computePresetRange(preset, now));
    }

    const daysCount = Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000) + 1;
    if (daysCount > MAX_RANGE_DAYS) {
      throw new BadRequestException(`Date range cannot exceed ${MAX_RANGE_DAYS} days`);
    }

    const toExclusive = addUtcDays(toDate, 1);
    const prevFrom = addUtcDays(fromDate, -daysCount);
    const prevTo = addUtcDays(fromDate, -1);

    const from = toUtcDateString(fromDate);
    const to = toUtcDateString(toDate);

    return {
      period: { preset, from, to, timezone: 'UTC' },
      comparisonPeriod: { from: toUtcDateString(prevFrom), to: toUtcDateString(prevTo) },
      fromTs: `${from}T00:00:00.000Z`,
      toExclusiveTs: `${toUtcDateString(toExclusive)}T00:00:00.000Z`,
      prevFromTs: `${toUtcDateString(prevFrom)}T00:00:00.000Z`,
      prevToExclusiveTs: `${from}T00:00:00.000Z`,
      daysCount,
      cacheKey: { preset, from, to },
    };
  }
}

export function buildDelta(current: number, previous: number): PeriodDelta {
  const deltaAmount = current - previous;
  const deltaPercent =
    previous === 0 ? null : Math.round((deltaAmount / Math.abs(previous)) * 10000) / 100;
  return { current, previous, deltaAmount, deltaPercent };
}

function buildPagination(page: number, pageSize: number, total: number): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}

function defaultGroupBy(daysCount: number): ReportGroupBy {
  if (daysCount <= 45) return ReportGroupBy.DAY;
  if (daysCount <= 180) return ReportGroupBy.WEEK;
  if (daysCount <= 730) return ReportGroupBy.MONTH;
  return ReportGroupBy.YEAR;
}

function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function utcDate(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day));
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function parseStrictUtcDate(input: string, fieldName: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  if (!match) {
    throw new BadRequestException(`${fieldName} must be a valid YYYY-MM-DD date`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = utcDate(year, month - 1, day);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException(`${fieldName} is not a valid calendar date`);
  }
  return parsed;
}

function computePresetRange(preset: ReportDatePreset, now: Date): { fromDate: Date; toDate: Date } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  const today = utcDate(y, m, d);

  switch (preset) {
    case ReportDatePreset.TODAY:
      return { fromDate: today, toDate: today };
    case ReportDatePreset.YESTERDAY: {
      const yesterday = addUtcDays(today, -1);
      return { fromDate: yesterday, toDate: yesterday };
    }
    case ReportDatePreset.THIS_WEEK: {
      // ISO week starting Monday (0=Sun -> offset 6, 1=Mon -> offset 0, ...)
      const mondayOffset = (today.getUTCDay() + 6) % 7;
      const start = addUtcDays(today, -mondayOffset);
      return { fromDate: start, toDate: addUtcDays(start, 6) };
    }
    case ReportDatePreset.LAST_WEEK: {
      const mondayOffset = (today.getUTCDay() + 6) % 7;
      const start = addUtcDays(today, -mondayOffset - 7);
      return { fromDate: start, toDate: addUtcDays(start, 6) };
    }
    case ReportDatePreset.THIS_MONTH:
      return { fromDate: utcDate(y, m, 1), toDate: utcDate(y, m + 1, 0) };
    case ReportDatePreset.LAST_MONTH:
      return { fromDate: utcDate(y, m - 1, 1), toDate: utcDate(y, m, 0) };
    case ReportDatePreset.THIS_QUARTER: {
      const qStartMonth = Math.floor(m / 3) * 3;
      return { fromDate: utcDate(y, qStartMonth, 1), toDate: utcDate(y, qStartMonth + 3, 0) };
    }
    case ReportDatePreset.LAST_QUARTER: {
      const qStartMonth = Math.floor(m / 3) * 3 - 3;
      return { fromDate: utcDate(y, qStartMonth, 1), toDate: utcDate(y, qStartMonth + 3, 0) };
    }
    case ReportDatePreset.THIS_YEAR:
      return { fromDate: utcDate(y, 0, 1), toDate: utcDate(y, 11, 31) };
    case ReportDatePreset.LAST_YEAR:
      return { fromDate: utcDate(y - 1, 0, 1), toDate: utcDate(y - 1, 11, 31) };
    case ReportDatePreset.CUSTOM:
      throw new BadRequestException('Custom preset requires from and to dates');
  }
}
