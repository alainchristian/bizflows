import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { MembershipRole } from '../common/memberships/membership-role.enum.js';
import { MembershipsService } from '../common/memberships/memberships.service.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { CreateExpenseCategoryDto } from './dto/create-expense-category.dto.js';
import { UpdateExpenseCategoryDto } from './dto/update-expense-category.dto.js';
import { ExpenseCategory } from './entities/expense-category.entity.js';
import { ExpenseCategoriesRepository } from './repositories/expense-categories.repository.js';

export const DEFAULT_EXPENSE_CATEGORY_NAMES = [
  'Rent',
  'Salaries',
  'Utilities',
  'Transport',
  'Supplies',
  'Marketing',
  'Software',
  'Taxes and fees',
  'Other',
] as const;

function auditableCategory(cat: Pick<ExpenseCategory, 'name' | 'isArchived'>) {
  return {
    name: cat.name,
    isArchived: cat.isArchived,
  };
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown; driverError?: { code?: unknown } }).code ??
    (err as { driverError?: { code?: unknown } }).driverError?.code;
  return code === '23505';
}

@Injectable()
export class ExpenseCategoriesService {
  constructor(
    private readonly categoriesRepo: ExpenseCategoriesRepository,
    private readonly membershipsService: MembershipsService,
    private readonly tenantContext: TenantContextStore,
    private readonly auditService: AuditService,
  ) {}

  async seedDefaultsForCurrentOrganization(): Promise<void> {
    await this.categoriesRepo.seedDefaults(DEFAULT_EXPENSE_CATEGORY_NAMES);
  }

  async list(actorUserId: string, includeArchived?: boolean): Promise<ExpenseCategory[]> {
    const orgId = this.tenantContext.organizationId!;
    const membership = await this.membershipsService.findMembership(actorUserId, orgId);
    const isMember = membership?.role === MembershipRole.MEMBER;
    const showArchived = isMember ? false : (includeArchived ?? true);
    return this.categoriesRepo.findAllForCurrentOrganization(showArchived);
  }

  async findByIdOrThrow(id: string): Promise<ExpenseCategory> {
    const category = await this.categoriesRepo.findOne({ where: { id } });
    if (!category) {
      throw new NotFoundException('Expense category not found');
    }
    return category;
  }

  async create(dto: CreateExpenseCategoryDto, actorUserId: string): Promise<ExpenseCategory> {
    const name = dto.name.trim();
    const existing = await this.categoriesRepo.findByLowerName(name);
    if (existing) {
      throw new ConflictException(`An expense category named "${name}" already exists`);
    }

    let created: ExpenseCategory;
    try {
      created = await this.categoriesRepo.create({
        name,
        isArchived: false,
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new ConflictException(`An expense category named "${name}" already exists`);
      }
      throw err;
    }

    await this.auditService.record({
      actorUserId,
      action: 'expense_category.created',
      entityType: 'expense_category',
      entityId: created.id,
      oldValue: null,
      newValue: auditableCategory(created),
    });

    return created;
  }

  async update(
    id: string,
    dto: UpdateExpenseCategoryDto,
    actorUserId: string,
  ): Promise<ExpenseCategory> {
    const category = await this.categoriesRepo.findByIdForUpdate(id);
    if (!category) {
      throw new NotFoundException('Expense category not found');
    }

    const oldValue = auditableCategory(category);
    const nextName = dto.name !== undefined ? dto.name.trim() : category.name;

    if (nextName.toLowerCase() !== category.name.trim().toLowerCase()) {
      const duplicate = await this.categoriesRepo.findByLowerName(nextName);
      if (duplicate && duplicate.id !== category.id) {
        throw new ConflictException(`An expense category named "${nextName}" already exists`);
      }
    }

    let updated: ExpenseCategory;
    try {
      updated = await this.categoriesRepo.mergeAndSave(category, {
        ...(dto.name !== undefined ? { name: nextName } : {}),
        ...(dto.isArchived !== undefined ? { isArchived: dto.isArchived } : {}),
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new ConflictException(`An expense category named "${nextName}" already exists`);
      }
      throw err;
    }

    await this.auditService.record({
      actorUserId,
      action: 'expense_category.updated',
      entityType: 'expense_category',
      entityId: updated.id,
      oldValue,
      newValue: auditableCategory(updated),
    });

    return updated;
  }
}
