import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../../common/tenant-context/tenant-context.store.js';
import { Quotation } from '../entities/quotation.entity.js';

@Injectable()
export class QuotationsRepository extends TenantScopedRepository<Quotation> {
  constructor(tenantContext: TenantContextStore) {
    super(Quotation, tenantContext);
  }

  listForCurrentOrganization(): Promise<Quotation[]> {
    return this.find({ order: { createdAt: 'DESC' } });
  }

  findByIdInCurrentOrganization(id: string): Promise<Quotation | null> {
    return this.findOne({ where: { id } });
  }

  /**
   * `TenantScopedRepository` has no `createQueryBuilder()` (CLAUDE.md rule
   * 3) -- a plain `find()` + `Math.max` in JS avoids needing one just to
   * compute a per-organization sequential number. Fine at MVP scale/write
   * concurrency; the table's unique `(organization_id, number)` index
   * (added in the migration) is the actual safety net against a race
   * producing a duplicate, not this method.
   */
  async nextNumber(): Promise<number> {
    const existing = await this.find({ select: { number: true } });
    return existing.reduce((max, q) => Math.max(max, q.number), 0) + 1;
  }
}
