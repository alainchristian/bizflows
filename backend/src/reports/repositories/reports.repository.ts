import { Injectable } from '@nestjs/common';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { Invoice } from '../../invoicing/entities/invoice.entity.js';
import { InvoiceStatus } from '../../invoicing/invoice-status.enum.js';
import { PaymentMethod } from '../../payments/payment-method.enum.js';
import { PaymentStatus } from '../../payments/payment-status.enum.js';
import { CustomerSortBy, ReportGroupBy, SortDirection } from '../dto/report-query.dto.js';
import type {
  AgingBucketKey,
  CollectionsByCustomerRow,
  CollectionsByMethodRow,
  CollectionTransactionRow,
  CustomerPerformanceRow,
  OverviewActivityItem,
  ReceivableCustomerRow,
  ReceivableInvoiceRow,
  RevenueByCustomerRow,
  RevenueByInvoiceRow,
  TaxByInvoiceRow,
  TaxCategoryBreakdownRow,
  TimeSeriesPoint,
} from '../types/report-responses.types.js';

const GROUP_BY_SQL: Record<ReportGroupBy, string> = {
  [ReportGroupBy.DAY]: 'day',
  [ReportGroupBy.WEEK]: 'week',
  [ReportGroupBy.MONTH]: 'month',
  [ReportGroupBy.YEAR]: 'year',
};

/**
 * Formats an invoice number padded to at least 4 digits without ever truncating numbers >= 10000
 * (PostgreSQL LPAD truncates strings longer than the target length).
 */
const INVOICE_NUMBER_SQL = `i.number_prefix || CASE WHEN i.number < 10000 THEN LPAD(i.number::text, 4, '0') ELSE i.number::text END`;

const CUSTOMER_SORT_SQL: Record<CustomerSortBy, string> = {
  [CustomerSortBy.TOTAL_INVOICED]: 'total_invoiced',
  [CustomerSortBy.TOTAL_COLLECTED]: 'total_collected',
  [CustomerSortBy.OUTSTANDING_BALANCE]: 'outstanding_balance',
  [CustomerSortBy.OVERDUE_BALANCE]: 'overdue_balance',
  [CustomerSortBy.INVOICE_COUNT]: 'invoice_count',
  [CustomerSortBy.LAST_TRANSACTION_DATE]: 'last_transaction_date',
};

export interface RevenueFilterOptions {
  customerId?: string;
  status?: InvoiceStatus;
  taxRuleId?: string;
}

export interface CollectionsFilterOptions {
  customerId?: string;
  method?: PaymentMethod;
}

export interface ReceivablesFilterOptions {
  customerId?: string;
  status?: InvoiceStatus;
}

export interface CustomerPerformanceFilterOptions {
  search?: string;
  customerId?: string;
}

export interface TaxFilterOptions {
  customerId?: string;
  taxRuleId?: string;
}

/**
 * Read-only SQL aggregation repository for Step 11 reporting.
 *
 * Uses the active request's transactional EntityManager from `TenantContextStore`
 * (so PostgreSQL RLS is always enforced) AND explicitly filters every table alias
 * by `organization_id = $1` per CLAUDE.md rule 3.
 */
@Injectable()
export class ReportsRepository {
  constructor(private readonly tenantContext: TenantContextStore) {}

  private get organizationId(): string {
    const organizationId = this.tenantContext.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    return organizationId;
  }

  private async query<T = Record<string, unknown>>(sql: string, params: unknown[]): Promise<T[]> {
    const manager = this.tenantContext.getRepository(Invoice).manager;
    return manager.query(sql, params) as Promise<T[]>;
  }

  async getAvailableCurrencies(): Promise<string[]> {
    const orgId = this.organizationId;
    const rows = await this.query<{ currency_code: string }>(
      `SELECT DISTINCT currency_code FROM (
         SELECT currency_code FROM invoices WHERE organization_id = $1
         UNION
         SELECT currency_code FROM payments WHERE organization_id = $1
       ) c
       ORDER BY currency_code ASC`,
      [orgId],
    );
    return rows.map((r) => r.currency_code);
  }

  async getCreditNotesTotal(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
  ): Promise<number> {
    const orgId = this.organizationId;
    const [row] = await this.query<{ total: string }>(
      `SELECT COALESCE(SUM(cn.amount), 0) AS total
       FROM credit_notes cn
       WHERE cn.organization_id = $1
         AND cn.currency_code = $2
         AND cn.created_at >= $3::timestamptz
         AND cn.created_at < $4::timestamptz`,
      [orgId, currencyCode, fromTs, toExclusiveTs],
    );
    return Number(row?.total ?? 0);
  }

  async getOverviewSnapshot(
    currencyCode: string,
    asOfDate: string,
    asOfExclusiveTs: string,
  ): Promise<{
    outstandingReceivables: number;
    overdueReceivables: number;
    paidInvoicesCount: number;
    outstandingInvoicesCount: number;
    overdueInvoicesCount: number;
    customerCount: number;
  }> {
    const orgId = this.organizationId;
    const [invRow] = await this.query<{
      outstanding_receivables: string;
      overdue_receivables: string;
      paid_count: string;
      outstanding_count: string;
      overdue_count: string;
    }>(
      `WITH paid_per_invoice AS (
         SELECT p.invoice_id, COALESCE(SUM(p.amount), 0) AS net_paid
         FROM payments p
         WHERE p.organization_id = $1
           AND p.paid_at < $4::timestamptz
           AND (
             p.status = 'completed'
             OR (p.status = 'refunded' AND COALESCE(p.refunded_at, p.updated_at) >= $4::timestamptz)
           )
         GROUP BY p.invoice_id
       ),
       credited_per_invoice AS (
         SELECT cn.invoice_id, COALESCE(SUM(cn.amount), 0) AS total_credited
         FROM credit_notes cn
         WHERE cn.organization_id = $1
           AND cn.created_at < $4::timestamptz
         GROUP BY cn.invoice_id
       ),
       invoice_balances AS (
         SELECT
           i.id,
           i.due_date,
           GREATEST(0, i.total_amount - COALESCE(cn.total_credited, 0) - COALESCE(pp.net_paid, 0)) AS outstanding,
           CASE
             WHEN GREATEST(0, i.total_amount - COALESCE(cn.total_credited, 0) - COALESCE(pp.net_paid, 0)) = 0 THEN 'paid'
             WHEN i.due_date < $3::date THEN 'overdue'
             WHEN COALESCE(pp.net_paid, 0) > 0 THEN 'partially_paid'
             ELSE 'sent'
           END AS derived_status
         FROM invoices i
         LEFT JOIN paid_per_invoice pp ON pp.invoice_id = i.id
         LEFT JOIN credited_per_invoice cn ON cn.invoice_id = i.id
         WHERE i.organization_id = $1
           AND i.currency_code = $2
           AND i.sent_at IS NOT NULL
           AND i.sent_at < $4::timestamptz
           AND (i.voided_at IS NULL OR i.voided_at >= $4::timestamptz)
           AND NOT (i.status = 'void' AND i.voided_at IS NULL)
       )
       SELECT
         COALESCE(SUM(CASE WHEN outstanding > 0 THEN outstanding ELSE 0 END), 0) AS outstanding_receivables,
         COALESCE(SUM(CASE WHEN outstanding > 0 AND due_date < $3::date THEN outstanding ELSE 0 END), 0) AS overdue_receivables,
         COUNT(*) FILTER (WHERE derived_status = 'paid') AS paid_count,
         COUNT(*) FILTER (WHERE outstanding > 0) AS outstanding_count,
         COUNT(*) FILTER (WHERE outstanding > 0 AND due_date < $3::date) AS overdue_count
       FROM invoice_balances`,
      [orgId, currencyCode, asOfDate, asOfExclusiveTs],
    );

    const [custRow] = await this.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM customers WHERE organization_id = $1`,
      [orgId],
    );

    return {
      outstandingReceivables: Number(invRow?.outstanding_receivables ?? 0),
      overdueReceivables: Number(invRow?.overdue_receivables ?? 0),
      paidInvoicesCount: Number(invRow?.paid_count ?? 0),
      outstandingInvoicesCount: Number(invRow?.outstanding_count ?? 0),
      overdueInvoicesCount: Number(invRow?.overdue_count ?? 0),
      customerCount: Number(custRow?.count ?? 0),
    };
  }

  async getRecentActivity(currencyCode: string, limit = 10): Promise<OverviewActivityItem[]> {
    const orgId = this.organizationId;
    const rows = await this.query<{
      id: string;
      type: 'invoice' | 'payment' | 'refund';
      reference: string;
      customer_id: string;
      customer_name: string;
      amount: string;
      status: string;
      occurred_at: Date | string;
    }>(
      `SELECT * FROM (
         SELECT
           i.id,
           'invoice' AS type,
           ${INVOICE_NUMBER_SQL} AS reference,
           i.customer_id,
           c.name AS customer_name,
           i.total_amount AS amount,
           i.status::text AS status,
           COALESCE(i.sent_at, i.created_at) AS occurred_at
         FROM invoices i
         INNER JOIN customers c ON c.id = i.customer_id AND c.organization_id = $1
         WHERE i.organization_id = $1
           AND i.currency_code = $2
           AND i.status IN ('sent', 'partially_paid', 'paid', 'overdue')
         UNION ALL
         SELECT
           p.id,
           CASE WHEN p.status = 'refunded' THEN 'refund' ELSE 'payment' END AS type,
           ${INVOICE_NUMBER_SQL} AS reference,
           p.customer_id,
           c.name AS customer_name,
           p.amount,
           p.status::text AS status,
           CASE WHEN p.status = 'refunded' THEN COALESCE(p.refunded_at, p.updated_at) ELSE p.paid_at END AS occurred_at
         FROM payments p
         INNER JOIN invoices i ON i.id = p.invoice_id AND i.organization_id = $1
         INNER JOIN customers c ON c.id = p.customer_id AND c.organization_id = $1
         WHERE p.organization_id = $1
           AND p.currency_code = $2
       ) activity
       ORDER BY occurred_at DESC
       LIMIT $3`,
      [orgId, currencyCode, limit],
    );

    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      reference: r.reference,
      customerId: r.customer_id,
      customerName: r.customer_name,
      amount: Number(r.amount),
      status: r.status,
      occurredAt: new Date(r.occurred_at).toISOString(),
    }));
  }

  private buildRevenueWhere(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: RevenueFilterOptions,
  ): { clause: string; params: unknown[] } {
    const params: unknown[] = [this.organizationId, currencyCode, fromTs, toExclusiveTs];
    const conditions = [
      `i.organization_id = $1`,
      `i.currency_code = $2`,
      `i.status IN ('sent', 'partially_paid', 'paid', 'overdue')`,
      `COALESCE(i.sent_at, i.created_at) >= $3::timestamptz`,
      `COALESCE(i.sent_at, i.created_at) < $4::timestamptz`,
    ];

    if (filters.customerId) {
      params.push(filters.customerId);
      conditions.push(`i.customer_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`i.status = $${params.length}`);
    }
    if (filters.taxRuleId) {
      params.push(filters.taxRuleId);
      conditions.push(
        `EXISTS (SELECT 1 FROM invoice_items ii WHERE ii.invoice_id = i.id AND ii.organization_id = $1 AND ii.tax_rule_id = $${params.length})`,
      );
    }

    return { clause: conditions.join(' AND '), params };
  }

  async getRevenueSummary(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: RevenueFilterOptions,
  ): Promise<{ subtotal: number; taxTotal: number; total: number; count: number }> {
    const { clause, params } = this.buildRevenueWhere(currencyCode, fromTs, toExclusiveTs, filters);
    const [row] = await this.query<{
      subtotal: string;
      tax_total: string;
      total: string;
      count: string;
    }>(
      `SELECT
         COALESCE(SUM(i.subtotal_amount), 0) AS subtotal,
         COALESCE(SUM(i.tax_total_amount), 0) AS tax_total,
         COALESCE(SUM(i.total_amount), 0) AS total,
         COUNT(*) AS count
       FROM invoices i
       WHERE ${clause}`,
      params,
    );
    return {
      subtotal: Number(row?.subtotal ?? 0),
      taxTotal: Number(row?.tax_total ?? 0),
      total: Number(row?.total ?? 0),
      count: Number(row?.count ?? 0),
    };
  }

  async getRevenueSeries(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    groupBy: ReportGroupBy,
    filters: RevenueFilterOptions,
    timezone = 'UTC',
  ): Promise<TimeSeriesPoint[]> {
    const unit = GROUP_BY_SQL[groupBy];
    const { clause, params } = this.buildRevenueWhere(currencyCode, fromTs, toExclusiveTs, filters);
    params.push(timezone);
    const tzParam = `$${params.length}`;
    const rows = await this.query<{ bucket: string; amount: string; count: string }>(
      `SELECT
         TO_CHAR(DATE_TRUNC('${unit}', COALESCE(i.sent_at, i.created_at) AT TIME ZONE ${tzParam}), 'YYYY-MM-DD') AS bucket,
         COALESCE(SUM(i.total_amount), 0) AS amount,
         COUNT(*) AS count
       FROM invoices i
       WHERE ${clause}
       GROUP BY 1
       ORDER BY 1 ASC`,
      params,
    );
    return rows.map((r) => ({
      bucket: r.bucket,
      amount: Number(r.amount),
      count: Number(r.count),
    }));
  }

  async getRevenueByCustomer(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: RevenueFilterOptions,
    limit = 20,
  ): Promise<RevenueByCustomerRow[]> {
    const { clause, params } = this.buildRevenueWhere(currencyCode, fromTs, toExclusiveTs, filters);
    params.push(limit);
    const rows = await this.query<{
      customer_id: string;
      customer_name: string;
      subtotal_amount: string;
      tax_total_amount: string;
      total_amount: string;
      invoice_count: string;
    }>(
      `SELECT
         i.customer_id,
         c.name AS customer_name,
         COALESCE(SUM(i.subtotal_amount), 0) AS subtotal_amount,
         COALESCE(SUM(i.tax_total_amount), 0) AS tax_total_amount,
         COALESCE(SUM(i.total_amount), 0) AS total_amount,
         COUNT(*) AS invoice_count
       FROM invoices i
       INNER JOIN customers c ON c.id = i.customer_id AND c.organization_id = $1
       WHERE ${clause}
       GROUP BY i.customer_id, c.name
       ORDER BY total_amount DESC, c.name ASC, i.customer_id ASC
       LIMIT $${params.length}`,
      params,
    );

    return rows.map((r) => ({
      customerId: r.customer_id,
      customerName: r.customer_name,
      subtotalAmount: Number(r.subtotal_amount),
      taxTotalAmount: Number(r.tax_total_amount),
      totalAmount: Number(r.total_amount),
      invoiceCount: Number(r.invoice_count),
    }));
  }

  async getRevenueByInvoice(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: RevenueFilterOptions,
    page: number,
    pageSize: number,
  ): Promise<{ rows: RevenueByInvoiceRow[]; total: number }> {
    const { clause, params } = this.buildRevenueWhere(currencyCode, fromTs, toExclusiveTs, filters);
    const [countRow] = await this.query<{ total: string }>(
      `SELECT COUNT(*) AS total FROM invoices i WHERE ${clause}`,
      params,
    );
    const total = Number(countRow?.total ?? 0);

    const offset = (page - 1) * pageSize;
    const pagedParams = [...params, pageSize, offset];
    const rows = await this.query<{
      invoice_id: string;
      invoice_number: string;
      customer_id: string;
      customer_name: string;
      status: InvoiceStatus;
      issued_at: Date | string;
      due_date: string;
      subtotal_amount: string;
      tax_total_amount: string;
      total_amount: string;
    }>(
      `SELECT
         i.id AS invoice_id,
         ${INVOICE_NUMBER_SQL} AS invoice_number,
         i.customer_id,
         c.name AS customer_name,
         i.status,
         COALESCE(i.sent_at, i.created_at) AS issued_at,
         TO_CHAR(i.due_date, 'YYYY-MM-DD') AS due_date,
         i.subtotal_amount,
         i.tax_total_amount,
         i.total_amount
       FROM invoices i
       INNER JOIN customers c ON c.id = i.customer_id AND c.organization_id = $1
       WHERE ${clause}
       ORDER BY COALESCE(i.sent_at, i.created_at) DESC, i.number DESC, i.id ASC
       LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`,
      pagedParams,
    );

    return {
      total,
      rows: rows.map((r) => ({
        invoiceId: r.invoice_id,
        invoiceNumber: r.invoice_number,
        customerId: r.customer_id,
        customerName: r.customer_name,
        status: r.status,
        issuedAt: new Date(r.issued_at).toISOString(),
        dueDate: r.due_date,
        subtotalAmount: Number(r.subtotal_amount),
        taxTotalAmount: Number(r.tax_total_amount),
        totalAmount: Number(r.total_amount),
      })),
    };
  }

  async getTaxBreakdown(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: TaxFilterOptions,
  ): Promise<TaxCategoryBreakdownRow[]> {
    const params: unknown[] = [this.organizationId, currencyCode, fromTs, toExclusiveTs];
    const conditions = [
      `ii.organization_id = $1`,
      `i.organization_id = $1`,
      `i.currency_code = $2`,
      `i.status IN ('sent', 'partially_paid', 'paid', 'overdue')`,
      `COALESCE(i.sent_at, i.created_at) >= $3::timestamptz`,
      `COALESCE(i.sent_at, i.created_at) < $4::timestamptz`,
    ];

    if (filters.customerId) {
      params.push(filters.customerId);
      conditions.push(`i.customer_id = $${params.length}`);
    }
    if (filters.taxRuleId) {
      params.push(filters.taxRuleId);
      conditions.push(`ii.tax_rule_id = $${params.length}`);
    }

    const rows = await this.query<{
      tax_rule_id: string | null;
      tax_rule_name: string | null;
      tax_rate_basis_points: string;
      tax_is_inclusive: boolean;
      taxable_amount: string;
      tax_amount: string;
      gross_amount: string;
      invoice_count: string;
    }>(
      `SELECT
         ii.tax_rule_id,
         COALESCE(ii.tax_rule_name, 'No Tax / Exempt') AS tax_rule_name,
         ii.tax_rate_basis_points,
         ii.tax_is_inclusive,
         COALESCE(SUM(ii.line_taxable_amount), 0) AS taxable_amount,
         COALESCE(SUM(ii.line_tax_amount), 0) AS tax_amount,
         COALESCE(SUM(ii.line_total_amount), 0) AS gross_amount,
         COUNT(DISTINCT i.id) AS invoice_count
       FROM invoice_items ii
       INNER JOIN invoices i ON i.id = ii.invoice_id AND i.organization_id = $1
       WHERE ${conditions.join(' AND ')}
       GROUP BY ii.tax_rule_id, COALESCE(ii.tax_rule_name, 'No Tax / Exempt'), ii.tax_rate_basis_points, ii.tax_is_inclusive
       ORDER BY tax_amount DESC, taxable_amount DESC`,
      params,
    );

    return rows.map((r) => ({
      taxRuleId: r.tax_rule_id,
      taxRuleName: r.tax_rule_name ?? 'No Tax / Exempt',
      taxRateBasisPoints: Number(r.tax_rate_basis_points),
      taxIsInclusive: Boolean(r.tax_is_inclusive),
      taxableAmount: Number(r.taxable_amount),
      taxAmount: Number(r.tax_amount),
      grossAmount: Number(r.gross_amount),
      invoiceCount: Number(r.invoice_count),
    }));
  }

  async getTaxByInvoice(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: TaxFilterOptions,
    page: number,
    pageSize: number,
  ): Promise<{ rows: TaxByInvoiceRow[]; total: number }> {
    const params: unknown[] = [this.organizationId, currencyCode, fromTs, toExclusiveTs];
    const conditions = [
      `ii.organization_id = $1`,
      `i.organization_id = $1`,
      `i.currency_code = $2`,
      `i.status IN ('sent', 'partially_paid', 'paid', 'overdue')`,
      `COALESCE(i.sent_at, i.created_at) >= $3::timestamptz`,
      `COALESCE(i.sent_at, i.created_at) < $4::timestamptz`,
    ];

    if (filters.customerId) {
      params.push(filters.customerId);
      conditions.push(`i.customer_id = $${params.length}`);
    }
    if (filters.taxRuleId) {
      params.push(filters.taxRuleId);
      conditions.push(`ii.tax_rule_id = $${params.length}`);
    }

    const where = conditions.join(' AND ');
    const [countRow] = await this.query<{ total: string }>(
      `SELECT COUNT(DISTINCT i.id) AS total
       FROM invoice_items ii
       INNER JOIN invoices i ON i.id = ii.invoice_id AND i.organization_id = $1
       WHERE ${where}`,
      params,
    );
    const total = Number(countRow?.total ?? 0);

    const offset = (page - 1) * pageSize;
    const pagedParams = [...params, pageSize, offset];
    const rows = await this.query<{
      invoice_id: string;
      invoice_number: string;
      customer_id: string;
      customer_name: string;
      status: InvoiceStatus;
      issued_at: Date | string;
      taxable_amount: string;
      tax_amount: string;
      gross_amount: string;
    }>(
      `SELECT
         i.id AS invoice_id,
         ${INVOICE_NUMBER_SQL} AS invoice_number,
         i.customer_id,
         c.name AS customer_name,
         i.status,
         COALESCE(i.sent_at, i.created_at) AS issued_at,
         COALESCE(SUM(ii.line_taxable_amount), 0) AS taxable_amount,
         COALESCE(SUM(ii.line_tax_amount), 0) AS tax_amount,
         COALESCE(SUM(ii.line_total_amount), 0) AS gross_amount
       FROM invoice_items ii
       INNER JOIN invoices i ON i.id = ii.invoice_id AND i.organization_id = $1
       INNER JOIN customers c ON c.id = i.customer_id AND c.organization_id = $1
       WHERE ${where}
       GROUP BY i.id, i.number_prefix, i.number, i.customer_id, c.name, i.status, i.sent_at, i.created_at
       ORDER BY COALESCE(i.sent_at, i.created_at) DESC, i.number DESC, i.id ASC
       LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`,
      pagedParams,
    );

    return {
      total,
      rows: rows.map((r) => ({
        invoiceId: r.invoice_id,
        invoiceNumber: r.invoice_number,
        customerId: r.customer_id,
        customerName: r.customer_name,
        status: r.status,
        issuedAt: new Date(r.issued_at).toISOString(),
        taxableAmount: Number(r.taxable_amount),
        taxAmount: Number(r.tax_amount),
        grossAmount: Number(r.gross_amount),
      })),
    };
  }

  private buildPaymentsWhere(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: CollectionsFilterOptions,
    completedOnly: boolean,
  ): { clause: string; params: unknown[] } {
    const params: unknown[] = [this.organizationId, currencyCode, fromTs, toExclusiveTs];
    const conditions = [
      `p.organization_id = $1`,
      `p.currency_code = $2`,
      `p.paid_at >= $3::timestamptz`,
      `p.paid_at < $4::timestamptz`,
    ];
    if (completedOnly) {
      conditions.push(`p.status = 'completed'`);
    }
    if (filters.customerId) {
      params.push(filters.customerId);
      conditions.push(`p.customer_id = $${params.length}`);
    }
    if (filters.method) {
      params.push(filters.method);
      conditions.push(`p.method = $${params.length}`);
    }
    return { clause: conditions.join(' AND '), params };
  }

  async getCollectionsSummary(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: CollectionsFilterOptions,
  ): Promise<{
    grossReceived: number;
    netCollected: number;
    refundTotals: number;
    completedCount: number;
    refundCount: number;
  }> {
    const { clause, params } = this.buildPaymentsWhere(
      currencyCode,
      fromTs,
      toExclusiveTs,
      filters,
      false,
    );
    const [paidRow] = await this.query<{
      gross_received: string;
      net_collected: string;
      completed_count: string;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN p.status IN ('completed', 'refunded') THEN p.amount ELSE 0 END), 0) AS gross_received,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS net_collected,
         COUNT(*) FILTER (WHERE p.status = 'completed') AS completed_count
       FROM payments p
       WHERE ${clause}`,
      params,
    );

    // Refunds are attributed to the period in which the refund occurred.
    const refundParams: unknown[] = [this.organizationId, currencyCode, fromTs, toExclusiveTs];
    const refundConditions = [
      `p.organization_id = $1`,
      `p.currency_code = $2`,
      `p.status = 'refunded'`,
      `COALESCE(p.refunded_at, p.updated_at) >= $3::timestamptz`,
      `COALESCE(p.refunded_at, p.updated_at) < $4::timestamptz`,
    ];
    if (filters.customerId) {
      refundParams.push(filters.customerId);
      refundConditions.push(`p.customer_id = $${refundParams.length}`);
    }
    if (filters.method) {
      refundParams.push(filters.method);
      refundConditions.push(`p.method = $${refundParams.length}`);
    }
    const [refundRow] = await this.query<{ refund_totals: string; refund_count: string }>(
      `SELECT
         COALESCE(SUM(p.amount), 0) AS refund_totals,
         COUNT(*) AS refund_count
       FROM payments p
       WHERE ${refundConditions.join(' AND ')}`,
      refundParams,
    );

    return {
      grossReceived: Number(paidRow?.gross_received ?? 0),
      netCollected: Number(paidRow?.net_collected ?? 0),
      completedCount: Number(paidRow?.completed_count ?? 0),
      refundTotals: Number(refundRow?.refund_totals ?? 0),
      refundCount: Number(refundRow?.refund_count ?? 0),
    };
  }

  async getCollectionsSeries(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    groupBy: ReportGroupBy,
    filters: CollectionsFilterOptions,
    timezone = 'UTC',
  ): Promise<TimeSeriesPoint[]> {
    const unit = GROUP_BY_SQL[groupBy];
    const { clause, params } = this.buildPaymentsWhere(
      currencyCode,
      fromTs,
      toExclusiveTs,
      filters,
      true,
    );
    params.push(timezone);
    const tzParam = `$${params.length}`;
    const rows = await this.query<{ bucket: string; amount: string; count: string }>(
      `SELECT
         TO_CHAR(DATE_TRUNC('${unit}', p.paid_at AT TIME ZONE ${tzParam}), 'YYYY-MM-DD') AS bucket,
         COALESCE(SUM(p.amount), 0) AS amount,
         COUNT(*) AS count
       FROM payments p
       WHERE ${clause}
       GROUP BY 1
       ORDER BY 1 ASC`,
      params,
    );
    return rows.map((r) => ({
      bucket: r.bucket,
      amount: Number(r.amount),
      count: Number(r.count),
    }));
  }

  async getCollectionsByMethod(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: CollectionsFilterOptions,
  ): Promise<CollectionsByMethodRow[]> {
    const { clause, params } = this.buildPaymentsWhere(
      currencyCode,
      fromTs,
      toExclusiveTs,
      filters,
      true,
    );
    const rows = await this.query<{ method: PaymentMethod; amount: string; count: string }>(
      `SELECT
         p.method,
         COALESCE(SUM(p.amount), 0) AS amount,
         COUNT(*) AS count
       FROM payments p
       WHERE ${clause}
       GROUP BY p.method
       ORDER BY amount DESC`,
      params,
    );
    const total = rows.reduce((sum, r) => sum + Number(r.amount), 0);
    return rows.map((r) => {
      const amount = Number(r.amount);
      return {
        method: r.method,
        amount,
        count: Number(r.count),
        sharePercent: total > 0 ? Math.round((amount / total) * 10000) / 100 : 0,
      };
    });
  }

  async getCollectionsByCustomer(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: CollectionsFilterOptions,
    limit = 20,
  ): Promise<CollectionsByCustomerRow[]> {
    const { clause, params } = this.buildPaymentsWhere(
      currencyCode,
      fromTs,
      toExclusiveTs,
      filters,
      false,
    );
    params.push(limit);
    const rows = await this.query<{
      customer_id: string;
      customer_name: string;
      net_collected: string;
      refunded_amount: string;
      payment_count: string;
    }>(
      `SELECT
         p.customer_id,
         c.name AS customer_name,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS net_collected,
         COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0) AS refunded_amount,
         COUNT(*) FILTER (WHERE p.status = 'completed') AS payment_count
       FROM payments p
       INNER JOIN customers c ON c.id = p.customer_id AND c.organization_id = $1
       WHERE ${clause}
       GROUP BY p.customer_id, c.name
       ORDER BY net_collected DESC, c.name ASC, p.customer_id ASC
       LIMIT $${params.length}`,
      params,
    );

    return rows.map((r) => ({
      customerId: r.customer_id,
      customerName: r.customer_name,
      netCollected: Number(r.net_collected),
      refundedAmount: Number(r.refunded_amount),
      paymentCount: Number(r.payment_count),
    }));
  }

  async getCollectionsTransactions(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    filters: CollectionsFilterOptions,
    page: number,
    pageSize: number,
  ): Promise<{ rows: CollectionTransactionRow[]; total: number }> {
    const { clause, params } = this.buildPaymentsWhere(
      currencyCode,
      fromTs,
      toExclusiveTs,
      filters,
      false,
    );
    const [countRow] = await this.query<{ total: string }>(
      `SELECT COUNT(*) AS total FROM payments p WHERE ${clause}`,
      params,
    );
    const total = Number(countRow?.total ?? 0);

    const offset = (page - 1) * pageSize;
    const pagedParams = [...params, pageSize, offset];
    const rows = await this.query<{
      payment_id: string;
      invoice_id: string;
      invoice_number: string;
      customer_id: string;
      customer_name: string;
      amount: string;
      method: PaymentMethod;
      status: PaymentStatus;
      paid_at: Date | string;
      refunded_at: Date | string | null;
      provider_reference: string | null;
    }>(
      `SELECT
         p.id AS payment_id,
         p.invoice_id,
         ${INVOICE_NUMBER_SQL} AS invoice_number,
         p.customer_id,
         c.name AS customer_name,
         p.amount,
         p.method,
         p.status,
         p.paid_at,
         p.refunded_at,
         p.provider_reference
       FROM payments p
       INNER JOIN invoices i ON i.id = p.invoice_id AND i.organization_id = $1
       INNER JOIN customers c ON c.id = p.customer_id AND c.organization_id = $1
       WHERE ${clause}
       ORDER BY p.paid_at DESC, p.created_at DESC, p.id ASC
       LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`,
      pagedParams,
    );

    return {
      total,
      rows: rows.map((r) => ({
        paymentId: r.payment_id,
        invoiceId: r.invoice_id,
        invoiceNumber: r.invoice_number,
        customerId: r.customer_id,
        customerName: r.customer_name,
        amount: Number(r.amount),
        method: r.method,
        status: r.status,
        paidAt: new Date(r.paid_at).toISOString(),
        refundedAt: r.refunded_at ? new Date(r.refunded_at).toISOString() : null,
        providerReference: r.provider_reference,
      })),
    };
  }

  private buildReceivablesCte(
    currencyCode: string,
    asOfDate: string,
    asOfExclusiveTs: string,
    filters: ReceivablesFilterOptions,
  ): { cte: string; params: unknown[] } {
    const params: unknown[] = [this.organizationId, currencyCode, asOfDate, asOfExclusiveTs];
    const outerFilters: string[] = [];
    if (filters.customerId) {
      params.push(filters.customerId);
      outerFilters.push(`customer_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      outerFilters.push(`status = $${params.length}`);
    }
    const outerFilterClause = outerFilters.length > 0 ? ` AND ${outerFilters.join(' AND ')}` : '';

    const cte = `
      WITH paid_per_invoice AS (
        SELECT p.invoice_id, COALESCE(SUM(p.amount), 0) AS net_paid
        FROM payments p
        WHERE p.organization_id = $1
          AND p.paid_at < $4::timestamptz
          AND (
            p.status = 'completed'
            OR (p.status = 'refunded' AND COALESCE(p.refunded_at, p.updated_at) >= $4::timestamptz)
          )
        GROUP BY p.invoice_id
      ),
      credited_per_invoice AS (
        SELECT cn.invoice_id, COALESCE(SUM(cn.amount), 0) AS total_credited
        FROM credit_notes cn
        WHERE cn.organization_id = $1
          AND cn.created_at < $4::timestamptz
        GROUP BY cn.invoice_id
      ),
      historical_invoices AS (
        SELECT
          i.id AS invoice_id,
          ${INVOICE_NUMBER_SQL} AS invoice_number,
          i.customer_id,
          c.name AS customer_name,
          i.sent_at AS issued_at,
          i.due_date,
          i.total_amount,
          COALESCE(cn.total_credited, 0) AS credited_amount,
          COALESCE(pp.net_paid, 0) AS paid_amount,
          GREATEST(0, i.total_amount - COALESCE(cn.total_credited, 0) - COALESCE(pp.net_paid, 0)) AS outstanding_amount,
          CASE
            WHEN GREATEST(0, i.total_amount - COALESCE(cn.total_credited, 0) - COALESCE(pp.net_paid, 0)) = 0 THEN 'paid'
            WHEN i.due_date < $3::date THEN 'overdue'
            WHEN COALESCE(pp.net_paid, 0) > 0 THEN 'partially_paid'
            ELSE 'sent'
          END AS status,
          ($3::date - i.due_date) AS days_overdue,
          CASE
            WHEN ($3::date - i.due_date) <= 0 THEN 'not_yet_due'
            WHEN ($3::date - i.due_date) BETWEEN 1 AND 30 THEN 'days_1_30'
            WHEN ($3::date - i.due_date) BETWEEN 31 AND 60 THEN 'days_31_60'
            WHEN ($3::date - i.due_date) BETWEEN 61 AND 90 THEN 'days_61_90'
            ELSE 'days_90_plus'
          END AS aging_bucket
        FROM invoices i
        INNER JOIN customers c ON c.id = i.customer_id AND c.organization_id = $1
        LEFT JOIN paid_per_invoice pp ON pp.invoice_id = i.id
        LEFT JOIN credited_per_invoice cn ON cn.invoice_id = i.id
        WHERE i.organization_id = $1
          AND i.currency_code = $2
          AND i.sent_at IS NOT NULL
          AND i.sent_at < $4::timestamptz
          AND (i.voided_at IS NULL OR i.voided_at >= $4::timestamptz)
          AND NOT (i.status = 'void' AND i.voided_at IS NULL)
      ),
      open_receivables AS (
        SELECT *
        FROM historical_invoices
        WHERE outstanding_amount > 0
          ${outerFilterClause}
      )`;

    return { cte, params };
  }

  async getReceivablesAggregates(
    currencyCode: string,
    asOfDate: string,
    asOfExclusiveTs: string,
    filters: ReceivablesFilterOptions,
  ): Promise<{
    totalOutstanding: number;
    overdueBalance: number;
    notYetDueBalance: number;
    outstandingInvoiceCount: number;
    overdueInvoiceCount: number;
    byStatus: { status: InvoiceStatus; invoiceCount: number; outstandingAmount: number }[];
    byBucket: { bucket: AgingBucketKey; invoiceCount: number; outstandingAmount: number }[];
    byCustomer: ReceivableCustomerRow[];
  }> {
    const { cte, params } = this.buildReceivablesCte(currencyCode, asOfDate, asOfExclusiveTs, filters);

    const [summaryRow] = await this.query<{
      total_outstanding: string;
      overdue_balance: string;
      not_yet_due_balance: string;
      outstanding_count: string;
      overdue_count: string;
    }>(
      `${cte}
       SELECT
         COALESCE(SUM(outstanding_amount), 0) AS total_outstanding,
         COALESCE(SUM(CASE WHEN days_overdue > 0 THEN outstanding_amount ELSE 0 END), 0) AS overdue_balance,
         COALESCE(SUM(CASE WHEN days_overdue <= 0 THEN outstanding_amount ELSE 0 END), 0) AS not_yet_due_balance,
         COUNT(*) AS outstanding_count,
         COUNT(*) FILTER (WHERE days_overdue > 0) AS overdue_count
       FROM open_receivables`,
      params,
    );

    const statusRows = await this.query<{
      status: InvoiceStatus;
      invoice_count: string;
      outstanding_amount: string;
    }>(
      `${cte}
       SELECT status, COUNT(*) AS invoice_count, COALESCE(SUM(outstanding_amount), 0) AS outstanding_amount
       FROM open_receivables
       GROUP BY status
       ORDER BY outstanding_amount DESC`,
      params,
    );

    const bucketRows = await this.query<{
      aging_bucket: AgingBucketKey;
      invoice_count: string;
      outstanding_amount: string;
    }>(
      `${cte}
       SELECT aging_bucket, COUNT(*) AS invoice_count, COALESCE(SUM(outstanding_amount), 0) AS outstanding_amount
       FROM open_receivables
       GROUP BY aging_bucket`,
      params,
    );

    const customerRows = await this.query<{
      customer_id: string;
      customer_name: string;
      invoice_count: string;
      outstanding_amount: string;
      overdue_amount: string;
      not_yet_due: string;
      days_1_30: string;
      days_31_60: string;
      days_61_90: string;
      days_90_plus: string;
    }>(
      `${cte}
       SELECT
         customer_id,
         customer_name,
         COUNT(*) AS invoice_count,
         COALESCE(SUM(outstanding_amount), 0) AS outstanding_amount,
         COALESCE(SUM(CASE WHEN days_overdue > 0 THEN outstanding_amount ELSE 0 END), 0) AS overdue_amount,
         COALESCE(SUM(CASE WHEN aging_bucket = 'not_yet_due' THEN outstanding_amount ELSE 0 END), 0) AS not_yet_due,
         COALESCE(SUM(CASE WHEN aging_bucket = 'days_1_30' THEN outstanding_amount ELSE 0 END), 0) AS days_1_30,
         COALESCE(SUM(CASE WHEN aging_bucket = 'days_31_60' THEN outstanding_amount ELSE 0 END), 0) AS days_31_60,
         COALESCE(SUM(CASE WHEN aging_bucket = 'days_61_90' THEN outstanding_amount ELSE 0 END), 0) AS days_61_90,
         COALESCE(SUM(CASE WHEN aging_bucket = 'days_90_plus' THEN outstanding_amount ELSE 0 END), 0) AS days_90_plus
       FROM open_receivables
       GROUP BY customer_id, customer_name
       ORDER BY outstanding_amount DESC, customer_name ASC, customer_id ASC`,
      params,
    );

    return {
      totalOutstanding: Number(summaryRow?.total_outstanding ?? 0),
      overdueBalance: Number(summaryRow?.overdue_balance ?? 0),
      notYetDueBalance: Number(summaryRow?.not_yet_due_balance ?? 0),
      outstandingInvoiceCount: Number(summaryRow?.outstanding_count ?? 0),
      overdueInvoiceCount: Number(summaryRow?.overdue_count ?? 0),
      byStatus: statusRows.map((r) => ({
        status: r.status,
        invoiceCount: Number(r.invoice_count),
        outstandingAmount: Number(r.outstanding_amount),
      })),
      byBucket: bucketRows.map((r) => ({
        bucket: r.aging_bucket,
        invoiceCount: Number(r.invoice_count),
        outstandingAmount: Number(r.outstanding_amount),
      })),
      byCustomer: customerRows.map((r) => ({
        customerId: r.customer_id,
        customerName: r.customer_name,
        invoiceCount: Number(r.invoice_count),
        outstandingAmount: Number(r.outstanding_amount),
        overdueAmount: Number(r.overdue_amount),
        notYetDue: Number(r.not_yet_due),
        days1To30: Number(r.days_1_30),
        days31To60: Number(r.days_31_60),
        days61To90: Number(r.days_61_90),
        days90Plus: Number(r.days_90_plus),
      })),
    };
  }

  async getReceivablesInvoices(
    currencyCode: string,
    asOfDate: string,
    asOfExclusiveTs: string,
    filters: ReceivablesFilterOptions,
    page: number,
    pageSize: number,
  ): Promise<{ rows: ReceivableInvoiceRow[]; total: number }> {
    const { cte, params } = this.buildReceivablesCte(currencyCode, asOfDate, asOfExclusiveTs, filters);
    const [countRow] = await this.query<{ total: string }>(
      `${cte} SELECT COUNT(*) AS total FROM open_receivables`,
      params,
    );
    const total = Number(countRow?.total ?? 0);

    const offset = (page - 1) * pageSize;
    const pagedParams = [...params, pageSize, offset];
    const rows = await this.query<{
      invoice_id: string;
      invoice_number: string;
      customer_id: string;
      customer_name: string;
      status: InvoiceStatus;
      issued_at: Date | string;
      due_date: string;
      total_amount: string;
      credited_amount: string;
      paid_amount: string;
      outstanding_amount: string;
      days_overdue: string;
      aging_bucket: AgingBucketKey;
    }>(
      `${cte}
       SELECT
         invoice_id,
         invoice_number,
         customer_id,
         customer_name,
         status,
         issued_at,
         TO_CHAR(due_date, 'YYYY-MM-DD') AS due_date,
         total_amount,
         credited_amount,
         paid_amount,
         outstanding_amount,
         days_overdue,
         aging_bucket
       FROM open_receivables
       ORDER BY days_overdue DESC, outstanding_amount DESC, invoice_id ASC
       LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`,
      pagedParams,
    );

    return {
      total,
      rows: rows.map((r) => ({
        invoiceId: r.invoice_id,
        invoiceNumber: r.invoice_number,
        customerId: r.customer_id,
        customerName: r.customer_name,
        status: r.status,
        issuedAt: new Date(r.issued_at).toISOString(),
        dueDate: r.due_date,
        totalAmount: Number(r.total_amount),
        creditedAmount: Number(r.credited_amount),
        paidAmount: Number(r.paid_amount),
        outstandingAmount: Number(r.outstanding_amount),
        daysOverdue: Number(r.days_overdue),
        agingBucket: r.aging_bucket,
      })),
    };
  }

  async getCustomerPerformance(
    currencyCode: string,
    fromTs: string,
    toExclusiveTs: string,
    asOfDate: string,
    asOfExclusiveTs: string,
    filters: CustomerPerformanceFilterOptions,
    sortBy: CustomerSortBy,
    sortDir: SortDirection,
    page: number,
    pageSize: number,
  ): Promise<{
    rows: CustomerPerformanceRow[];
    total: number;
    summary: {
      totalCustomers: number;
      activeCustomersInPeriod: number;
      totalInvoiced: number;
      totalCollected: number;
      totalOutstanding: number;
    };
  }> {
    const params: unknown[] = [
      this.organizationId,
      currencyCode,
      fromTs,
      toExclusiveTs,
      asOfDate,
      asOfExclusiveTs,
    ];
    const customerConditions = [`c.organization_id = $1`];

    if (filters.customerId) {
      params.push(filters.customerId);
      customerConditions.push(`c.id = $${params.length}`);
    }
    if (filters.search?.trim()) {
      params.push(`%${filters.search.trim()}%`);
      customerConditions.push(
        `(c.name ILIKE $${params.length} OR COALESCE(c.email, '') ILIKE $${params.length})`,
      );
    }

    const cte = `
      WITH paid_per_invoice AS (
        SELECT p.invoice_id, COALESCE(SUM(p.amount), 0) AS net_paid
        FROM payments p
        WHERE p.organization_id = $1
          AND p.paid_at < $6::timestamptz
          AND (
            p.status = 'completed'
            OR (p.status = 'refunded' AND COALESCE(p.refunded_at, p.updated_at) >= $6::timestamptz)
          )
        GROUP BY p.invoice_id
      ),
      credited_per_invoice AS (
        SELECT cn.invoice_id, COALESCE(SUM(cn.amount), 0) AS total_credited
        FROM credit_notes cn
        WHERE cn.organization_id = $1
          AND cn.created_at < $6::timestamptz
        GROUP BY cn.invoice_id
      ),
      invoiced_in_period AS (
        SELECT
          i.customer_id,
          COALESCE(SUM(i.total_amount), 0) AS total_invoiced,
          COUNT(*) AS invoice_count,
          MAX(COALESCE(i.sent_at, i.created_at)) AS last_invoice_at
        FROM invoices i
        WHERE i.organization_id = $1
          AND i.currency_code = $2
          AND i.status IN ('sent', 'partially_paid', 'paid', 'overdue')
          AND COALESCE(i.sent_at, i.created_at) >= $3::timestamptz
          AND COALESCE(i.sent_at, i.created_at) < $4::timestamptz
        GROUP BY i.customer_id
      ),
      collected_in_period AS (
        SELECT
          p.customer_id,
          COALESCE(SUM(p.amount), 0) AS total_collected,
          MAX(p.paid_at) AS last_payment_at
        FROM payments p
        WHERE p.organization_id = $1
          AND p.currency_code = $2
          AND p.status = 'completed'
          AND p.paid_at >= $3::timestamptz
          AND p.paid_at < $4::timestamptz
        GROUP BY p.customer_id
      ),
      open_balances AS (
        SELECT
          i.customer_id,
          COALESCE(SUM(GREATEST(0, i.total_amount - COALESCE(cn.total_credited, 0) - COALESCE(pp.net_paid, 0))), 0) AS outstanding_balance,
          COALESCE(SUM(CASE WHEN i.due_date < $5::date THEN GREATEST(0, i.total_amount - COALESCE(cn.total_credited, 0) - COALESCE(pp.net_paid, 0)) ELSE 0 END), 0) AS overdue_balance
        FROM invoices i
        LEFT JOIN paid_per_invoice pp ON pp.invoice_id = i.id
        LEFT JOIN credited_per_invoice cn ON cn.invoice_id = i.id
        WHERE i.organization_id = $1
          AND i.currency_code = $2
          AND i.sent_at IS NOT NULL
          AND i.sent_at < $6::timestamptz
          AND (i.voided_at IS NULL OR i.voided_at >= $6::timestamptz)
          AND NOT (i.status = 'void' AND i.voided_at IS NULL)
        GROUP BY i.customer_id
      ),
      customer_metrics AS (
        SELECT
          c.id AS customer_id,
          c.name AS customer_name,
          c.email AS customer_email,
          COALESCE(ip.total_invoiced, 0) AS total_invoiced,
          COALESCE(cp.total_collected, 0) AS total_collected,
          COALESCE(ob.outstanding_balance, 0) AS outstanding_balance,
          COALESCE(ob.overdue_balance, 0) AS overdue_balance,
          COALESCE(ip.invoice_count, 0) AS invoice_count,
          CASE WHEN COALESCE(ip.invoice_count, 0) > 0
            THEN ROUND(COALESCE(ip.total_invoiced, 0)::numeric / ip.invoice_count)::bigint
            ELSE 0
          END AS average_invoice_value,
          CASE
            WHEN ip.last_invoice_at IS NULL THEN cp.last_payment_at
            WHEN cp.last_payment_at IS NULL THEN ip.last_invoice_at
            ELSE GREATEST(ip.last_invoice_at, cp.last_payment_at)
          END AS last_transaction_date
        FROM customers c
        LEFT JOIN invoiced_in_period ip ON ip.customer_id = c.id
        LEFT JOIN collected_in_period cp ON cp.customer_id = c.id
        LEFT JOIN open_balances ob ON ob.customer_id = c.id
        WHERE ${customerConditions.join(' AND ')}
      )`;

    const [summaryRow] = await this.query<{
      total_customers: string;
      active_customers: string;
      total_invoiced: string;
      total_collected: string;
      total_outstanding: string;
    }>(
      `${cte}
       SELECT
         COUNT(*) AS total_customers,
         COUNT(*) FILTER (WHERE total_invoiced > 0 OR total_collected > 0) AS active_customers,
         COALESCE(SUM(total_invoiced), 0) AS total_invoiced,
         COALESCE(SUM(total_collected), 0) AS total_collected,
         COALESCE(SUM(outstanding_balance), 0) AS total_outstanding
       FROM customer_metrics`,
      params,
    );

    const sortColumn = CUSTOMER_SORT_SQL[sortBy];
    const dir = sortDir === SortDirection.ASC ? 'ASC' : 'DESC';
    const offset = (page - 1) * pageSize;
    const pagedParams = [...params, pageSize, offset];

    const rows = await this.query<{
      customer_id: string;
      customer_name: string;
      customer_email: string | null;
      total_invoiced: string;
      total_collected: string;
      outstanding_balance: string;
      overdue_balance: string;
      invoice_count: string;
      average_invoice_value: string;
      last_transaction_date: Date | string | null;
    }>(
      `${cte}
       SELECT *
       FROM customer_metrics
       ORDER BY ${sortColumn} ${dir} NULLS LAST, customer_name ASC, customer_id ASC
       LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`,
      pagedParams,
    );

    const total = Number(summaryRow?.total_customers ?? 0);
    return {
      total,
      summary: {
        totalCustomers: total,
        activeCustomersInPeriod: Number(summaryRow?.active_customers ?? 0),
        totalInvoiced: Number(summaryRow?.total_invoiced ?? 0),
        totalCollected: Number(summaryRow?.total_collected ?? 0),
        totalOutstanding: Number(summaryRow?.total_outstanding ?? 0),
      },
      rows: rows.map((r) => ({
        customerId: r.customer_id,
        customerName: r.customer_name,
        customerEmail: r.customer_email,
        totalInvoiced: Number(r.total_invoiced),
        totalCollected: Number(r.total_collected),
        outstandingBalance: Number(r.outstanding_balance),
        overdueBalance: Number(r.overdue_balance),
        invoiceCount: Number(r.invoice_count),
        averageInvoiceValue: Number(r.average_invoice_value),
        lastTransactionDate: r.last_transaction_date
          ? new Date(r.last_transaction_date).toISOString()
          : null,
      })),
    };
  }
}
