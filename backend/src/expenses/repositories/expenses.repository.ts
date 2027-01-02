import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { Expense } from '../entities/expense.entity.js';
import { ExpensePaymentMethod } from '../expense-payment-method.enum.js';
import { ExpenseStatus } from '../expense-status.enum.js';

export interface ExpenseListFilter {
  from?: string;
  to?: string;
  categoryId?: string;
  currencyCode?: string;
  status?: ExpenseStatus;
  createdByUserId?: string;
}

export interface ExpenseRowView {
  id: string;
  organizationId: string;
  categoryId: string;
  categoryName: string;
  categoryArchived: boolean;
  createdByUserId: string;
  createdByName: string;
  expenseDate: string;
  description: string;
  amount: number;
  currencyCode: string;
  supplierName: string | null;
  paymentMethod: ExpensePaymentMethod | null;
  reference: string | null;
  status: ExpenseStatus;
  voidedAt: string | null;
  voidedByUserId: string | null;
  voidReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CurrencyTotalRow {
  currencyCode: string;
  totalAmount: number;
  count: number;
}

export interface ExpenseCategoryBreakdownRow {
  categoryId: string;
  categoryName: string;
  totalAmount: number;
  count: number;
}

interface RawExpenseRow {
  id: string;
  organization_id: string;
  category_id: string;
  category_name: string;
  category_archived: boolean;
  created_by_user_id: string;
  created_by_name: string;
  expense_date: string | Date;
  description: string;
  amount: string | number;
  currency_code: string;
  supplier_name: string | null;
  payment_method: ExpensePaymentMethod | null;
  reference: string | null;
  status: ExpenseStatus;
  voided_at: Date | string | null;
  voided_by_user_id: string | null;
  void_reason: string | null;
  version: number | string;
  created_at: Date | string;
  updated_at: Date | string;
}

function formatDateCol(val: string | Date): string {
  if (typeof val === 'string') return val.slice(0, 10);
  const y = val.getFullYear();
  const m = String(val.getMonth() + 1).padStart(2, '0');
  const d = String(val.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function mapRawExpense(r: RawExpenseRow): ExpenseRowView {
  return {
    id: r.id,
    organizationId: r.organization_id,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryArchived: Boolean(r.category_archived),
    createdByUserId: r.created_by_user_id,
    createdByName: r.created_by_name,
    expenseDate: formatDateCol(r.expense_date),
    description: r.description,
    amount: Number(r.amount),
    currencyCode: r.currency_code.trim(),
    supplierName: r.supplier_name,
    paymentMethod: r.payment_method,
    reference: r.reference,
    status: r.status,
    voidedAt: r.voided_at ? new Date(r.voided_at).toISOString() : null,
    voidedByUserId: r.voided_by_user_id,
    voidReason: r.void_reason,
    version: Number(r.version),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

@Injectable()
export class ExpensesRepository extends TenantScopedRepository<Expense> {
  constructor(private readonly ctx: TenantContextStore) {
    super(Expense, ctx);
  }

  async getTodayInTimezone(timezone: string): Promise<string> {
    const rows: Array<{ today: string }> = await this.ctx.manager.query(
      `SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today`,
      [timezone],
    );
    return rows[0].today;
  }

  async findByIdForUpdate(id: string): Promise<Expense | null> {
    const orgId = this.ctx.organizationId!;
    return this.ctx
      .getRepository(Expense)
      .createQueryBuilder('e')
      .setLock('pessimistic_write')
      .where('e.organization_id = :orgId AND e.id = :id', { orgId, id })
      .getOne();
  }

  async findViewById(id: string): Promise<ExpenseRowView | null> {
    const orgId = this.ctx.organizationId!;
    const rows: RawExpenseRow[] = await this.ctx.manager.query(
      `SELECT e.id, e.organization_id, e.category_id,
              c.name AS category_name, c.is_archived AS category_archived,
              e.created_by_user_id, u.full_name AS created_by_name,
              to_char(e.expense_date, 'YYYY-MM-DD') AS expense_date,
              e.description, e.amount, e.currency_code,
              e.supplier_name, e.payment_method, e.reference,
              e.status, e.voided_at, e.voided_by_user_id, e.void_reason,
              e.version, e.created_at, e.updated_at
       FROM expenses e
       INNER JOIN expense_categories c
         ON c.organization_id = e.organization_id AND c.id = e.category_id
       INNER JOIN users u ON u.id = e.created_by_user_id
       WHERE e.organization_id = $1 AND e.id = $2`,
      [orgId, id],
    );
    return rows[0] ? mapRawExpense(rows[0]) : null;
  }

  async markVoided(
    id: string,
    actorUserId: string,
    reason: string,
  ): Promise<void> {
    const orgId = this.ctx.organizationId!;
    await this.ctx.manager.query(
      `UPDATE expenses
       SET status = 'void',
           voided_at = now(),
           voided_by_user_id = $3,
           void_reason = $4,
           version = version + 1,
           updated_at = now()
       WHERE organization_id = $1 AND id = $2`,
      [orgId, id, actorUserId, reason],
    );
  }

  private buildFilterSql(filter: ExpenseListFilter): {
    whereClause: string;
    params: unknown[];
  } {
    const orgId = this.ctx.organizationId!;
    const conditions: string[] = ['e.organization_id = $1'];
    const params: unknown[] = [orgId];

    if (filter.from) {
      params.push(filter.from);
      conditions.push(`e.expense_date >= $${params.length}::date`);
    }
    if (filter.to) {
      params.push(filter.to);
      conditions.push(`e.expense_date <= $${params.length}::date`);
    }
    if (filter.categoryId) {
      params.push(filter.categoryId);
      conditions.push(`e.category_id = $${params.length}::uuid`);
    }
    if (filter.currencyCode) {
      params.push(filter.currencyCode);
      conditions.push(`e.currency_code = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      conditions.push(`e.status = $${params.length}`);
    }
    if (filter.createdByUserId) {
      params.push(filter.createdByUserId);
      conditions.push(`e.created_by_user_id = $${params.length}::uuid`);
    }

    return {
      whereClause: conditions.join(' AND '),
      params,
    };
  }

  async listPaginated(
    filter: ExpenseListFilter,
    page: number,
    pageSize: number,
  ): Promise<{
    items: ExpenseRowView[];
    totalItems: number;
    totalsByCurrency: CurrencyTotalRow[];
  }> {
    const { whereClause, params } = this.buildFilterSql(filter);
    const offset = (page - 1) * pageSize;

    const countRows: Array<{ total: string }> = await this.ctx.manager.query(
      `SELECT count(*)::text AS total FROM expenses e WHERE ${whereClause}`,
      params,
    );
    const totalItems = Number(countRows[0]?.total ?? 0);

    // Totals per currency for the ENTIRE filtered set, always excluding voided expenses.
    const totalsRows: Array<{
      currency_code: string;
      total_amount: string;
      cnt: string;
    }> = await this.ctx.manager.query(
      `SELECT e.currency_code,
              COALESCE(SUM(e.amount), 0)::text AS total_amount,
              COUNT(*)::text AS cnt
       FROM expenses e
       WHERE ${whereClause} AND e.status = 'recorded'
       GROUP BY e.currency_code
       ORDER BY e.currency_code ASC`,
      params,
    );

    const rowParams = [...params, pageSize, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const rows: RawExpenseRow[] = await this.ctx.manager.query(
      `SELECT e.id, e.organization_id, e.category_id,
              c.name AS category_name, c.is_archived AS category_archived,
              e.created_by_user_id, u.full_name AS created_by_name,
              to_char(e.expense_date, 'YYYY-MM-DD') AS expense_date,
              e.description, e.amount, e.currency_code,
              e.supplier_name, e.payment_method, e.reference,
              e.status, e.voided_at, e.voided_by_user_id, e.void_reason,
              e.version, e.created_at, e.updated_at
       FROM expenses e
       INNER JOIN expense_categories c
         ON c.organization_id = e.organization_id AND c.id = e.category_id
       INNER JOIN users u ON u.id = e.created_by_user_id
       WHERE ${whereClause}
       ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      rowParams,
    );

    return {
      items: rows.map(mapRawExpense),
      totalItems,
      totalsByCurrency: totalsRows.map((t) => ({
        currencyCode: t.currency_code.trim(),
        totalAmount: Number(t.total_amount),
        count: Number(t.cnt),
      })),
    };
  }

  async getPeriodSummaryByCurrency(
    currencyCode: string,
    fromDate: string,
    toDate: string,
  ): Promise<{
    totalAmount: number;
    count: number;
    byCategory: ExpenseCategoryBreakdownRow[];
  }> {
    const orgId = this.ctx.organizationId!;
    const rows: Array<{
      category_id: string;
      category_name: string;
      total_amount: string;
      cnt: string;
    }> = await this.ctx.manager.query(
      `SELECT e.category_id,
              c.name AS category_name,
              COALESCE(SUM(e.amount), 0)::text AS total_amount,
              COUNT(*)::text AS cnt
       FROM expenses e
       INNER JOIN expense_categories c
         ON c.organization_id = e.organization_id AND c.id = e.category_id
       WHERE e.organization_id = $1
         AND e.currency_code = $2
         AND e.status = 'recorded'
         AND e.expense_date >= $3::date
         AND e.expense_date <= $4::date
       GROUP BY e.category_id, c.name
       ORDER BY SUM(e.amount) DESC, lower(c.name) ASC`,
      [orgId, currencyCode, fromDate, toDate],
    );

    const byCategory = rows.map((r) => ({
      categoryId: r.category_id,
      categoryName: r.category_name,
      totalAmount: Number(r.total_amount),
      count: Number(r.cnt),
    }));

    let totalAmount = 0;
    let count = 0;
    for (const c of byCategory) {
      totalAmount += c.totalAmount;
      count += c.count;
    }

    return { totalAmount, count, byCategory };
  }

  async listForExport(
    currencyCode: string,
    fromDate: string,
    toDate: string,
    options: { categoryId?: string; status?: ExpenseStatus; limit: number },
  ): Promise<ExpenseRowView[]> {
    const orgId = this.ctx.organizationId!;
    const conditions: string[] = [
      'e.organization_id = $1',
      'e.currency_code = $2',
      'e.expense_date >= $3::date',
      'e.expense_date <= $4::date',
    ];
    const params: unknown[] = [orgId, currencyCode, fromDate, toDate];

    if (options.categoryId) {
      params.push(options.categoryId);
      conditions.push(`e.category_id = $${params.length}::uuid`);
    }
    if (options.status) {
      params.push(options.status);
      conditions.push(`e.status = $${params.length}`);
    } else {
      conditions.push(`e.status = 'recorded'`);
    }

    params.push(options.limit);
    const limitIdx = params.length;

    const rows: RawExpenseRow[] = await this.ctx.manager.query(
      `SELECT e.id, e.organization_id, e.category_id,
              c.name AS category_name, c.is_archived AS category_archived,
              e.created_by_user_id, u.full_name AS created_by_name,
              to_char(e.expense_date, 'YYYY-MM-DD') AS expense_date,
              e.description, e.amount, e.currency_code,
              e.supplier_name, e.payment_method, e.reference,
              e.status, e.voided_at, e.voided_by_user_id, e.void_reason,
              e.version, e.created_at, e.updated_at
       FROM expenses e
       INNER JOIN expense_categories c
         ON c.organization_id = e.organization_id AND c.id = e.category_id
       INNER JOIN users u ON u.id = e.created_by_user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC
       LIMIT $${limitIdx}`,
      params,
    );
    return rows.map(mapRawExpense);
  }

  async getDistinctCurrencies(): Promise<string[]> {
    const orgId = this.ctx.organizationId!;
    const rows: Array<{ currency_code: string }> = await this.ctx.manager.query(
      `SELECT DISTINCT currency_code
       FROM expenses
       WHERE organization_id = $1 AND status = 'recorded'
       ORDER BY currency_code ASC`,
      [orgId],
    );
    return rows.map((r) => r.currency_code.trim());
  }
}
