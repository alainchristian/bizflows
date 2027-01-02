import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import {
  localMidnightToUtcIso,
  normalizeTimezoneOrUtc,
} from '../common/intl/reference-data.js';
import { ExpensesService } from '../expenses/expenses.service.js';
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

export const REPORTS_EXPORT_MAX_ROWS = 'REPORTS_EXPORT_MAX_ROWS';
export const DEFAULT_REPORTS_EXPORT_MAX_ROWS = 50_000;

@Injectable()
export class ReportsExportService {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly reportsRepository: ReportsRepository,
    private readonly organizationsService: OrganizationsService,
    private readonly auditService: AuditService,
    @Optional()
    @Inject(REPORTS_EXPORT_MAX_ROWS)
    private readonly maxRows: number = DEFAULT_REPORTS_EXPORT_MAX_ROWS,
    @Optional()
    private readonly expensesService?: ExpensesService,
  ) {}

  async buildCsvExport(
    query: ReportExportQueryDto,
    actorUserId: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const org = await this.organizationsService.getCurrentOrganization();
    const currencyCode = query.currencyCode ?? org.baseCurrency;
    const timezone = normalizeTimezoneOrUtc(org.timezone);

    const isAsOfReport =
      query.type === ReportExportType.RECEIVABLES ||
      query.type === ReportExportType.RECEIVABLES_AGING;

    const resolvedWindow = isAsOfReport
      ? null
      : this.reportsService.resolveWindow(query, new Date(), timezone);
    const asOfDate = this.reportsService.resolveAsOfDate(query.asOf, new Date(), timezone);
    const asOfExclusiveTs = localMidnightToUtcIso(addOneUtcDay(asOfDate), timezone);

    const filename = isAsOfReport
      ? `bizflow-${query.type}-${currencyCode}-asof-${asOfDate}.csv`
      : `bizflow-${query.type}-${currencyCode}-${resolvedWindow!.period.from}_${resolvedWindow!.period.to}.csv`;

    const { headers, lines } = await this.fetchAllRows(
      query,
      currencyCode,
      timezone,
      resolvedWindow,
      asOfDate,
      asOfExclusiveTs,
    );

    // Record one audit entry per export (who, type, filters -- NEVER search text or row data).
    await this.auditService.record({
      actorUserId,
      action: 'report.exported',
      entityType: 'report_export',
      entityId: org.id,
      newValue: buildAuditMetadata(
        query,
        currencyCode,
        resolvedWindow?.period,
        isAsOfReport ? asOfDate : undefined,
      ),
    });

    const csvTextPayload = UTF8_BOM + formatCsvHeaderRow(headers) + lines.join('');
    return {
      buffer: Buffer.from(csvTextPayload, 'utf8'),
      filename,
    };
  }

  private assertWithinRowLimit(rowCount: number): void {
    if (rowCount > this.maxRows) {
      throw new BadRequestException(
        `Export exceeds the maximum of ${this.maxRows} rows. Please choose a narrower date range or filter and try again.`,
      );
    }
  }

  private async fetchAllRows(
    query: ReportExportQueryDto,
    currencyCode: string,
    timezone: string,
    resolvedWindow: ReturnType<ReportsService['resolveWindow']> | null,
    asOfDate: string,
    asOfExclusiveTs: string,
  ): Promise<{ headers: string[]; lines: string[] }> {
    const queryLimit = this.maxRows + 1;

    switch (query.type) {
      case ReportExportType.REVENUE: {
        const res = await this.reportsRepository.getRevenueByInvoice(
          currencyCode,
          resolvedWindow!.fromTs,
          resolvedWindow!.toExclusiveTs,
          {
            customerId: query.customerId,
            status: query.status,
            taxRuleId: query.taxRuleId,
          },
          1,
          queryLimit,
        );
        this.assertWithinRowLimit(res.rows.length);
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Status',
            'Issued Date',
            'Due Date',
            'Subtotal',
            'Tax',
            'Total',
            'Currency',
          ],
          lines: res.rows.map((r) =>
            formatCsvRow([
              csvText(r.invoiceNumber),
              csvText(r.customerName),
              csvText(formatCsvInvoiceStatus(r.status)),
              csvText(formatCsvDate(r.issuedAt, timezone)),
              csvText(formatCsvDate(r.dueDate, timezone)),
              csvNumber(formatCsvAmount(r.subtotalAmount, currencyCode)),
              csvNumber(formatCsvAmount(r.taxTotalAmount, currencyCode)),
              csvNumber(formatCsvAmount(r.totalAmount, currencyCode)),
              csvText(currencyCode),
            ]),
          ),
        };
      }

      case ReportExportType.COLLECTIONS: {
        const res = await this.reportsRepository.getCollectionsTransactions(
          currencyCode,
          resolvedWindow!.fromTs,
          resolvedWindow!.toExclusiveTs,
          {
            customerId: query.customerId,
            method: query.method,
          },
          1,
          queryLimit,
        );
        this.assertWithinRowLimit(res.rows.length);
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Payment Method',
            'Status',
            'Paid Date',
            'Refunded Date',
            'Reference',
            'Amount',
            'Currency',
          ],
          lines: res.rows.map((r) =>
            formatCsvRow([
              csvText(r.invoiceNumber),
              csvText(r.customerName),
              csvText(r.method),
              csvText(r.status),
              csvText(formatCsvDate(r.paidAt, timezone)),
              csvText(formatCsvDate(r.refundedAt, timezone)),
              csvText(r.providerReference),
              csvNumber(formatCsvAmount(r.amount, currencyCode)),
              csvText(currencyCode),
            ]),
          ),
        };
      }

      case ReportExportType.RECEIVABLES: {
        const res = await this.reportsRepository.getReceivablesInvoices(
          currencyCode,
          asOfDate,
          asOfExclusiveTs,
          {
            customerId: query.customerId,
            status: query.status,
          },
          1,
          queryLimit,
        );
        this.assertWithinRowLimit(res.rows.length);
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Status',
            'Issued Date',
            'Due Date',
            'Days Overdue',
            'Aging Bucket',
            'Total',
            'Credited',
            'Paid',
            'Outstanding',
            'Currency',
          ],
          lines: res.rows.map((r) =>
            formatCsvRow([
              csvText(r.invoiceNumber),
              csvText(r.customerName),
              csvText(formatCsvInvoiceStatus(r.status)),
              csvText(formatCsvDate(r.issuedAt, timezone)),
              csvText(formatCsvDate(r.dueDate, timezone)),
              csvNumber(Math.max(0, r.daysOverdue)),
              csvText(r.agingBucket),
              csvNumber(formatCsvAmount(r.totalAmount, currencyCode)),
              csvNumber(formatCsvAmount(r.creditedAmount, currencyCode)),
              csvNumber(formatCsvAmount(r.paidAmount, currencyCode)),
              csvNumber(formatCsvAmount(r.outstandingAmount, currencyCode)),
              csvText(currencyCode),
            ]),
          ),
        };
      }

      case ReportExportType.RECEIVABLES_AGING: {
        const aging = await this.reportsService.getReceivablesAging(query);
        this.assertWithinRowLimit(aging.buckets.length);
        return {
          headers: ['Aging Bucket', 'Invoice Count', 'Outstanding', 'Share Percent', 'Currency'],
          lines: aging.buckets.map((b) =>
            formatCsvRow([
              csvText(b.label),
              csvNumber(b.invoiceCount),
              csvNumber(formatCsvAmount(b.outstandingAmount, currencyCode)),
              csvNumber(b.sharePercent.toFixed(2)),
              csvText(currencyCode),
            ]),
          ),
        };
      }

      case ReportExportType.CUSTOMERS: {
        const sortBy = query.sortBy ?? CustomerSortBy.TOTAL_INVOICED;
        const sortDir = query.sortDir ?? SortDirection.DESC;
        const res = await this.reportsRepository.getCustomerPerformance(
          currencyCode,
          resolvedWindow!.fromTs,
          resolvedWindow!.toExclusiveTs,
          asOfDate,
          asOfExclusiveTs,
          {
            search: query.search,
            customerId: query.customerId,
          },
          sortBy,
          sortDir,
          1,
          queryLimit,
        );
        this.assertWithinRowLimit(res.rows.length);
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
            'Last Transaction Date',
            'Currency',
          ],
          lines: res.rows.map((r) =>
            formatCsvRow([
              csvText(r.customerName),
              csvText(r.customerEmail),
              csvNumber(r.invoiceCount),
              csvNumber(formatCsvAmount(r.totalInvoiced, currencyCode)),
              csvNumber(formatCsvAmount(r.totalCollected, currencyCode)),
              csvNumber(formatCsvAmount(r.outstandingBalance, currencyCode)),
              csvNumber(formatCsvAmount(r.overdueBalance, currencyCode)),
              csvNumber(formatCsvAmount(r.averageInvoiceValue, currencyCode)),
              csvText(formatCsvDate(r.lastTransactionDate, timezone)),
              csvText(currencyCode),
            ]),
          ),
        };
      }

      case ReportExportType.TAXES: {
        const res = await this.reportsRepository.getTaxByInvoice(
          currencyCode,
          resolvedWindow!.fromTs,
          resolvedWindow!.toExclusiveTs,
          {
            customerId: query.customerId,
            taxRuleId: query.taxRuleId,
          },
          1,
          queryLimit,
        );
        this.assertWithinRowLimit(res.rows.length);
        return {
          headers: [
            'Invoice Number',
            'Customer',
            'Status',
            'Issued Date',
            'Taxable Amount',
            'Tax Amount',
            'Gross Amount',
            'Currency',
          ],
          lines: res.rows.map((r) =>
            formatCsvRow([
              csvText(r.invoiceNumber),
              csvText(r.customerName),
              csvText(formatCsvInvoiceStatus(r.status)),
              csvText(formatCsvDate(r.issuedAt, timezone)),
              csvNumber(formatCsvAmount(r.taxableAmount, currencyCode)),
              csvNumber(formatCsvAmount(r.taxAmount, currencyCode)),
              csvNumber(formatCsvAmount(r.grossAmount, currencyCode)),
              csvText(currencyCode),
            ]),
          ),
        };
      }

      case ReportExportType.EXPENSES: {
        const rows = this.expensesService
          ? await this.expensesService.listForReportExport(
              currencyCode,
              resolvedWindow!.period.from,
              resolvedWindow!.period.to,
              { limit: queryLimit },
            )
          : [];
        this.assertWithinRowLimit(rows.length);
        return {
          headers: [
            'Date',
            'Category',
            'Description',
            'Supplier',
            'Payment Method',
            'Reference',
            'Status',
            'Amount',
            'Currency',
            'Recorded By',
          ],
          lines: rows.map((r) =>
            formatCsvRow([
              csvText(r.expenseDate),
              csvText(r.categoryName),
              csvText(r.description),
              csvText(r.supplierName ?? ''),
              csvText(r.paymentMethod ?? ''),
              csvText(r.reference ?? ''),
              csvText(r.status),
              csvNumber(formatCsvAmount(r.amount, currencyCode)),
              csvText(currencyCode),
              csvText(r.createdByName),
            ]),
          ),
        };
      }
    }
  }
}

function formatCsvInvoiceStatus(status: string): string {
  return status === 'sent' ? 'Issued' : status;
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
