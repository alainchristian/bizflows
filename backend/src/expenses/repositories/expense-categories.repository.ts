import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { ExpenseCategory } from '../entities/expense-category.entity.js';

@Injectable()
export class ExpenseCategoriesRepository extends TenantScopedRepository<ExpenseCategory> {
  constructor(private readonly ctx: TenantContextStore) {
    super(ExpenseCategory, ctx);
  }

  async findAllForCurrentOrganization(includeArchived: boolean): Promise<ExpenseCategory[]> {
    const orgId = this.ctx.organizationId!;
    const qb = this.ctx
      .getRepository(ExpenseCategory)
      .createQueryBuilder('cat')
      .where('cat.organization_id = :orgId', { orgId })
      .orderBy('lower(cat.name)', 'ASC')
      .addOrderBy('cat.id', 'ASC');

    if (!includeArchived) {
      qb.andWhere('cat.is_archived = false');
    }

    return qb.getMany();
  }

  async findByIdForUpdate(id: string): Promise<ExpenseCategory | null> {
    const orgId = this.ctx.organizationId!;
    return this.ctx
      .getRepository(ExpenseCategory)
      .createQueryBuilder('cat')
      .setLock('pessimistic_write')
      .where('cat.organization_id = :orgId AND cat.id = :id', { orgId, id })
      .getOne();
  }

  async findByLowerName(name: string): Promise<ExpenseCategory | null> {
    const orgId = this.ctx.organizationId!;
    return this.ctx
      .getRepository(ExpenseCategory)
      .createQueryBuilder('cat')
      .where('cat.organization_id = :orgId AND lower(trim(cat.name)) = lower(trim(:name))', {
        orgId,
        name,
      })
      .getOne();
  }

  async seedDefaults(names: readonly string[]): Promise<void> {
    const orgId = this.ctx.organizationId!;
    if (names.length === 0) return;
    await this.ctx.manager.query(
      `INSERT INTO "expense_categories" ("organization_id", "name")
       SELECT $1::uuid, unnest($2::varchar[])
       ON CONFLICT DO NOTHING`,
      [orgId, names],
    );
  }
}
