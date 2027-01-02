import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { normalizeTimezoneOrUtc } from '../common/intl/reference-data.js';
import { MembershipRole } from '../common/memberships/membership-role.enum.js';
import { MembershipsService } from '../common/memberships/memberships.service.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import { ListExpensesQueryDto } from './dto/list-expenses-query.dto.js';
import { UpdateExpenseDto } from './dto/update-expense.dto.js';
import { VoidExpenseDto } from './dto/void-expense.dto.js';
import { Expense } from './entities/expense.entity.js';
import { ExpenseCategoriesService } from './expense-categories.service.js';
import { ExpenseStatus } from './expense-status.enum.js';
import {
  type CurrencyTotalRow,
  type ExpenseCategoryBreakdownRow,
  type ExpenseRowView,
  ExpensesRepository,
} from './repositories/expenses.repository.js';

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 25;

export function isRealCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() + 1 === m &&
    check.getUTCDate() === d
  );
}

function auditableExpense(e: Pick<
  Expense,
  | 'expenseDate'
  | 'categoryId'
  | 'description'
  | 'amount'
  | 'currencyCode'
  | 'supplierName'
  | 'paymentMethod'
  | 'reference'
  | 'status'
  | 'voidReason'
>) {
  return {
    expenseDate: e.expenseDate,
    categoryId: e.categoryId,
    description: e.description,
    amount: e.amount,
    currencyCode: e.currencyCode.trim(),
    supplierName: e.supplierName,
    paymentMethod: e.paymentMethod,
    reference: e.reference,
    status: e.status,
    voidReason: e.voidReason,
  };
}

export interface PaginatedExpensesResponse {
  items: ExpenseRowView[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  totalsByCurrency: CurrencyTotalRow[];
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly expensesRepo: ExpensesRepository,
    private readonly categoriesService: ExpenseCategoriesService,
    @Inject(forwardRef(() => OrganizationsService))
    private readonly organizationsService: OrganizationsService,
    private readonly membershipsService: MembershipsService,
    private readonly tenantContext: TenantContextStore,
    private readonly auditService: AuditService,
  ) {}

  private async assertValidExpenseDate(dateStr: string): Promise<void> {
    if (!isRealCalendarDate(dateStr)) {
      throw new BadRequestException(`Invalid calendar date: ${dateStr}`);
    }
    const org = await this.organizationsService.getCurrentOrganization();
    const tz = normalizeTimezoneOrUtc(org.timezone);
    const todayInOrgTz = await this.expensesRepo.getTodayInTimezone(tz);
    if (dateStr > todayInOrgTz) {
      throw new BadRequestException(
        `Expense date (${dateStr}) cannot be later than today (${todayInOrgTz}) in the organization timezone`,
      );
    }
  }

  private async getActorRole(actorUserId: string): Promise<MembershipRole> {
    const orgId = this.tenantContext.organizationId!;
    const membership = await this.membershipsService.findMembership(actorUserId, orgId);
    return membership?.role ?? MembershipRole.MEMBER;
  }

  async create(dto: CreateExpenseDto, actorUserId: string): Promise<ExpenseRowView> {
    await this.assertValidExpenseDate(dto.expenseDate);

    const category = await this.categoriesService.findByIdOrThrow(dto.categoryId);
    if (category.isArchived) {
      throw new BadRequestException('Archived categories cannot be chosen for new expenses');
    }

    const created = await this.expensesRepo.create({
      categoryId: category.id,
      createdByUserId: actorUserId,
      expenseDate: dto.expenseDate,
      description: dto.description.trim(),
      amount: dto.amount,
      currencyCode: dto.currencyCode.toUpperCase(),
      supplierName: dto.supplierName ?? null,
      paymentMethod: dto.paymentMethod ?? null,
      reference: dto.reference ?? null,
      status: ExpenseStatus.RECORDED,
      voidedAt: null,
      voidedByUserId: null,
      voidReason: null,
      version: 1,
    });

    await this.auditService.record({
      actorUserId,
      action: 'expense.created',
      entityType: 'expense',
      entityId: created.id,
      oldValue: null,
      newValue: auditableExpense(created),
    });

    const view = await this.expensesRepo.findViewById(created.id);
    if (!view) {
      throw new NotFoundException('Expense not found');
    }
    return view;
  }

  async list(
    query: ListExpensesQueryDto,
    actorUserId: string,
  ): Promise<PaginatedExpensesResponse> {
    if (query.from && !isRealCalendarDate(query.from)) {
      throw new BadRequestException(`Invalid calendar date for from: ${query.from}`);
    }
    if (query.to && !isRealCalendarDate(query.to)) {
      throw new BadRequestException(`Invalid calendar date for to: ${query.to}`);
    }
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('from date cannot be after to date');
    }

    const role = await this.getActorRole(actorUserId);
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;

    const { items, totalItems, totalsByCurrency } = await this.expensesRepo.listPaginated(
      {
        from: query.from,
        to: query.to,
        categoryId: query.categoryId,
        currencyCode: query.currencyCode?.toUpperCase(),
        status: query.status,
        createdByUserId: role === MembershipRole.MEMBER ? actorUserId : undefined,
      },
      page,
      pageSize,
    );

    return {
      items,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize),
      },
      totalsByCurrency,
    };
  }

  async findById(id: string, actorUserId: string): Promise<ExpenseRowView> {
    const view = await this.expensesRepo.findViewById(id);
    if (!view) {
      throw new NotFoundException('Expense not found');
    }

    const role = await this.getActorRole(actorUserId);
    if (role === MembershipRole.MEMBER && view.createdByUserId !== actorUserId) {
      throw new NotFoundException('Expense not found');
    }

    return view;
  }

  async update(
    id: string,
    dto: UpdateExpenseDto,
    actorUserId: string,
  ): Promise<ExpenseRowView> {
    const expense = await this.expensesRepo.findByIdForUpdate(id);
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    if (expense.status === ExpenseStatus.VOID) {
      throw new ConflictException('Voided expenses cannot be edited');
    }

    if (dto.version !== undefined && expense.version !== dto.version) {
      throw new ConflictException(
        'This expense was modified by someone else. Please reload and try again.',
      );
    }

    if (dto.expenseDate !== undefined) {
      await this.assertValidExpenseDate(dto.expenseDate);
    }

    if (dto.categoryId !== undefined && dto.categoryId !== expense.categoryId) {
      const nextCategory = await this.categoriesService.findByIdOrThrow(dto.categoryId);
      if (nextCategory.isArchived) {
        throw new BadRequestException('Archived categories cannot be chosen for expenses');
      }
    }

    const oldValue = auditableExpense(expense);

    const updated = await this.expensesRepo.mergeAndSave(expense, {
      ...(dto.expenseDate !== undefined ? { expenseDate: dto.expenseDate } : {}),
      ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
      ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
      ...(dto.amount !== undefined ? { amount: dto.amount } : {}),
      ...(dto.currencyCode !== undefined ? { currencyCode: dto.currencyCode.toUpperCase() } : {}),
      ...(dto.supplierName !== undefined ? { supplierName: dto.supplierName } : {}),
      ...(dto.paymentMethod !== undefined ? { paymentMethod: dto.paymentMethod } : {}),
      ...(dto.reference !== undefined ? { reference: dto.reference } : {}),
      version: expense.version + 1,
    });

    await this.auditService.record({
      actorUserId,
      action: 'expense.updated',
      entityType: 'expense',
      entityId: updated.id,
      oldValue,
      newValue: auditableExpense(updated),
    });

    const view = await this.expensesRepo.findViewById(updated.id);
    if (!view) {
      throw new NotFoundException('Expense not found');
    }
    return view;
  }

  async void(
    id: string,
    dto: VoidExpenseDto,
    actorUserId: string,
  ): Promise<ExpenseRowView> {
    const expense = await this.expensesRepo.findByIdForUpdate(id);
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    if (expense.status === ExpenseStatus.VOID) {
      throw new ConflictException('Expense is already voided');
    }

    if (dto.version !== undefined && expense.version !== dto.version) {
      throw new ConflictException(
        'This expense was modified by someone else. Please reload and try again.',
      );
    }

    const oldValue = auditableExpense(expense);
    const reason = dto.reason.trim();

    await this.expensesRepo.markVoided(expense.id, actorUserId, reason);

    await this.auditService.record({
      actorUserId,
      action: 'expense.voided',
      entityType: 'expense',
      entityId: expense.id,
      oldValue,
      newValue: {
        ...oldValue,
        status: ExpenseStatus.VOID,
        voidReason: reason,
      },
    });

    const view = await this.expensesRepo.findViewById(expense.id);
    if (!view) {
      throw new NotFoundException('Expense not found');
    }
    return view;
  }

  /**
   * Read-only report helper consumed by ReportsModule (using ExpensesService
   * instead of touching expense tables directly).
   */
  getPeriodSummaryForReport(
    currencyCode: string,
    fromDate: string,
    toDate: string,
  ): Promise<{
    totalAmount: number;
    count: number;
    byCategory: ExpenseCategoryBreakdownRow[];
  }> {
    return this.expensesRepo.getPeriodSummaryByCurrency(currencyCode, fromDate, toDate);
  }

  listForReportExport(
    currencyCode: string,
    fromDate: string,
    toDate: string,
    options: { categoryId?: string; status?: ExpenseStatus; limit: number },
  ): Promise<ExpenseRowView[]> {
    return this.expensesRepo.listForExport(currencyCode, fromDate, toDate, options);
  }

  getAvailableCurrenciesForReport(): Promise<string[]> {
    return this.expensesRepo.getDistinctCurrencies();
  }
}
