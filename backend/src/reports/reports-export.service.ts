import { Injectable } from '@nestjs/common';
import { once } from 'node:events';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import {
  csvNumber,
  csvText,
  formatCsvAmount,
  formatCsvDate,
  formatCsvHeaderRow,
  formatCsvRow,
  UTF8_BOM,
} from './csv.util.js';
import { ReportExportQueryDto, ReportExportType } from './dto/report-export-query.dto.js';
import { CustomerSortBy, SortDirection } from './dto/report-query.dto.js';
import { ReportsService } from './reports.service.js';
import { ReportsRepository } from './repositories/reports.repository.js';

const EXPORT_CHUNK_SIZE = 200;

@Injectable()
export class ReportsExportService {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly reportsRepository: ReportsRepository,
    private readonly organizationsService: OrganizationsService,
    private readonly auditService: AuditService,
  ) {}

  async streamCsvExport(
    query: ReportExportQueryDto,
    actorUserId: string,
    res: Response,
  ): Promise<void> {
    const org = await this.organizationsService.getCurrentOrganization();
    const currencyCode = query.currencyCode ?? org.baseCurrency;

    const isAsOfReport =
      query.type === ReportExportType.RECEIVABLES ||
      query.type === ReportExportType.RECEIVABLES_AGING;

    const resolvedWindow = isAsOfReport ? null : this.reportsService.resolveWindow(query);
    const asOfDate = this.reportsService.resolveAsOfDate(query.asOf);
    const asOfExclusiveTs = `${addOneUtcDay(asOfDate)}T00:00:00.000Z`;

    const filename = isAsOfReport
      ? `bizflow-${query.type}-${currencyCode}-asof-${asOfDate}.csv`
      : `bizflow-${query.type}-${currencyCode}-${resolvedWindow!.period.from}_${resolvedWindow!.period.to}.csv`;

    // Build headers + chunk fetcher based on report type (using exact same repository queries as JSON reports)
    const { headers, fetchChunk } = this.buildExporter(
      query,
      currencyCode,
      resolvedWindow,
      asOfDate,
      asOfExclusiveTs,
    );

    // Fetch the first chunk BEFORE writing headers or first byte so any pre-stream error returns normal JSON.
    const firstChunk = await fetchChunk(1);

    // Record one audit entry per export (who, type, filters -- NEVER search text or row data).
    await this.auditService.record({
      actorUserId,
      action: 'report.exported',
      entityType: 'report_export',
      entityId: org.id,
      newValue: buildAuditMetadata(query, currencyCode, resolvedWindow?.period, isAsOfReport ? asOfDate : undefined),
    });

    // Headers + BOM + CSV header row
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');

    try {
      await writeChunk(res, UTF8_BOM + formatCsvHeaderRow(headers));

      let currentRows = firstChunk.lines;
      let page = 1;
      const total = firstChunk.total;

      while (true) {
        if (currentRows.length > 0) {
          await writeChunk(res, currentRows.join(''));
        }
        if (page * EXPORT_CHUNK_SIZE >= total || currentRows.length < EXPORT_CHUNK_SIZE) {
          break;
        }
        page += 1;
        const nextChunk = await fetchChunk(page);
        currentRows = nextChunk.lines;
        if (currentRows.length === 0) {
          break;
        }
      }

      res.end();
    } catch (err) {
      // Mid-stream failure: break the download cleanly, never end it as if complete.
      const error = err instanceof Error ? err : new Error(String(err));
      res.destroy(error);
    }
  }

  private buildExporter(
    query: ReportExportQueryDto,
    currencyCode: string,
    resolvedWindow: ReturnType<ReportsService['resolveWindow']> | null,
    asOfDate: string,
    asOfExclusiveTs: string,
  ): {
    headers: string[];
    fetchChunk: (page: number) => Promise<{ lines: string[]; total: number }>;
  } {
    switch (query.type) {
      case ReportExportType.REVENUE: {
        const filters = {
          customerId: query.customerId,
          status: query.status,
          taxRuleId: query.taxRuleId,
        };
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Status',
            'Issued Date (UTC)',
            'Due Date (UTC)',
            'Subtotal',
            'Tax',
            'Total',
            'Currency',
          ],
          fetchChunk: async (page) => {
            const res = await this.reportsRepository.getRevenueByInvoice(
              currencyCode,
              resolvedWindow!.fromTs,
              resolvedWindow!.toExclusiveTs,
              filters,
              page,
              EXPORT_CHUNK_SIZE,
            );
            return {
              total: res.total,
              lines: res.rows.map((r) =>
                formatCsvRow([
                  csvText(r.invoiceNumber),
                  csvText(r.customerName),
                  csvText(r.status),
                  csvText(formatCsvDate(r.issuedAt)),
                  csvText(formatCsvDate(r.dueDate)),
                  csvNumber(formatCsvAmount(r.subtotalAmount)),
                  csvNumber(formatCsvAmount(r.taxTotalAmount)),
                  csvNumber(formatCsvAmount(r.totalAmount)),
                  csvText(currencyCode),
                ]),
              ),
            };
          },
        };
      }

      case ReportExportType.COLLECTIONS: {
        const filters = {
          customerId: query.customerId,
          method: query.method,
        };
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Payment Method',
            'Status',
            'Paid Date (UTC)',
            'Refunded Date (UTC)',
            'Reference',
            'Amount',
            'Currency',
          ],
          fetchChunk: async (page) => {
            const res = await this.reportsRepository.getCollectionsTransactions(
              currencyCode,
              resolvedWindow!.fromTs,
              resolvedWindow!.toExclusiveTs,
              filters,
              page,
              EXPORT_CHUNK_SIZE,
            );
            return {
              total: res.total,
              lines: res.rows.map((r) =>
                formatCsvRow([
                  csvText(r.invoiceNumber),
                  csvText(r.customerName),
                  csvText(r.method),
                  csvText(r.status),
                  csvText(formatCsvDate(r.paidAt)),
                  csvText(formatCsvDate(r.refundedAt)),
                  csvText(r.providerReference),
                  csvNumber(formatCsvAmount(r.amount)),
                  csvText(currencyCode),
                ]),
              ),
            };
          },
        };
      }

      case ReportExportType.RECEIVABLES: {
        const filters = {
          customerId: query.customerId,
          status: query.status,
        };
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Status',
            'Issued Date (UTC)',
            'Due Date (UTC)',
            'Days Overdue',
            'Aging Bucket',
            'Total',
            'Credited',
            'Paid',
            'Outstanding',
            'Currency',
          ],
          fetchChunk: async (page) => {
            const res = await this.reportsRepository.getReceivablesInvoices(
              currencyCode,
              asOfDate,
              asOfExclusiveTs,
              filters,
              page,
              EXPORT_CHUNK_SIZE,
            );
            return {
              total: res.total,
              lines: res.rows.map((r) =>
                formatCsvRow([
                  csvText(r.invoiceNumber),
                  csvText(r.customerName),
                  csvText(r.status),
                  csvText(formatCsvDate(r.issuedAt)),
                  csvText(formatCsvDate(r.dueDate)),
                  csvNumber(r.daysOverdue),
                  csvText(r.agingBucket),
                  csvNumber(formatCsvAmount(r.totalAmount)),
                  csvNumber(formatCsvAmount(r.creditedAmount)),
                  csvNumber(formatCsvAmount(r.paidAmount)),
                  csvNumber(formatCsvAmount(r.outstandingAmount)),
                  csvText(currencyCode),
                ]),
              ),
            };
          },
        };
      }

      case ReportExportType.RECEIVABLES_AGING: {
        return {
          headers: ['Aging Bucket', 'Invoice Count', 'Outstanding', 'Share Percent', 'Currency'],
          fetchChunk: async (page) => {
            if (page > 1) return { lines: [], total: 0 };
            const aging = await this.reportsService.getReceivablesAging(query);
            return {
              total: aging.buckets.length,
              lines: aging.buckets.map((b) =>
                formatCsvRow([
                  csvText(b.label),
                  csvNumber(b.invoiceCount),
                  csvNumber(formatCsvAmount(b.outstandingAmount)),
                  csvNumber(b.sharePercent.toFixed(2)),
                  csvText(currencyCode),
                ]),
              ),
            };
          },
        };
      }

      case ReportExportType.CUSTOMERS: {
        const filters = {
          search: query.search,
          customerId: query.customerId,
        };
        const sortBy = query.sortBy ?? CustomerSortBy.TOTAL_INVOICED;
        const sortDir = query.sortDir ?? SortDirection.DESC;
        return {
          headers: [
            'Customer',
            'Email',
            'Invoice Count',
            'Total Invoiced',
            'Total Collected',
            'Outstanding Balance',
            'Overdue Balance',
            'Average Invoice Value',
            'Last Transaction Date (UTC)',
            'Currency',
          ],
          fetchChunk: async (page) => {
            const res = await this.reportsRepository.getCustomerPerformance(
              currencyCode,
              resolvedWindow!.fromTs,
              resolvedWindow!.toExclusiveTs,
              asOfDate,
              asOfExclusiveTs,
              filters,
              sortBy,
              sortDir,
              page,
              EXPORT_CHUNK_SIZE,
            );
            return {
              total: res.total,
              lines: res.rows.map((r) =>
                formatCsvRow([
                  csvText(r.customerName),
                  csvText(r.customerEmail),
                  csvNumber(r.invoiceCount),
                  csvNumber(formatCsvAmount(r.totalInvoiced)),
                  csvNumber(formatCsvAmount(r.totalCollected)),
                  csvNumber(formatCsvAmount(r.outstandingBalance)),
                  csvNumber(formatCsvAmount(r.overdueBalance)),
                  csvNumber(formatCsvAmount(r.averageInvoiceValue)),
                  csvText(formatCsvDate(r.lastTransactionDate)),
                  csvText(currencyCode),
                ]),
              ),
            };
          },
        };
      }

      case ReportExportType.TAXES: {
        const filters = {
          customerId: query.customerId,
          taxRuleId: query.taxRuleId,
        };
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Status',
            'Issued Date (UTC)',
            'Taxable Amount',
            'Tax Amount',
            'Gross Amount',
            'Currency',
          ],
          fetchChunk: async (page) => {
            const res = await this.reportsRepository.getTaxByInvoice(
              currencyCode,
              resolvedWindow!.fromTs,
              resolvedWindow!.toExclusiveTs,
              filters,
              page,
              EXPORT_CHUNK_SIZE,
            );
            return {
              total: res.total,
              lines: res.rows.map((r) =>
                formatCsvRow([
                  csvText(r.invoiceNumber),
                  csvText(r.customerName),
                  csvText(r.status),
                  csvText(formatCsvDate(r.issuedAt)),
                  csvNumber(formatCsvAmount(r.taxableAmount)),
                  csvNumber(formatCsvAmount(r.taxAmount)),
                  csvNumber(formatCsvAmount(r.grossAmount)),
                  csvText(currencyCode),
                ]),
              ),
            };
          },
        };
      }
    }
  }
}

async function writeChunk(res: Response, chunk: string): Promise<void> {
  if (!res.write(chunk, 'utf8')) {
    await once(res, 'drain');
  }
}

function addOneUtcDay(yyyyMmDd: string): string {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10);
}

function buildAuditMetadata(
  query: ReportExportQueryDto,
  currencyCode: string,
  period?: { preset: string; from: string; to: string },
  asOfDate?: string,
): Record<string, unknown> {
  const meta: Record<string, unknown> = {
    type: query.type,
    currencyCode,
  };
  if (period) {
    meta.preset = period.preset;
    meta.from = period.from;
    meta.to = period.to;
  }
  if (asOfDate) {
    meta.asOf = asOfDate;
  }
  if (query.customerId) meta.customerId = query.customerId;
  if (query.status) meta.status = query.status;
  if (query.method) meta.method = query.method;
  if (query.taxRuleId) meta.taxRuleId = query.taxRuleId;
  if (query.sortBy) meta.sortBy = query.sortBy;
  if (query.sortDir) meta.sortDir = query.sortDir;
  // Explicitly omit query.search (and never log row data)
  return meta;
}
