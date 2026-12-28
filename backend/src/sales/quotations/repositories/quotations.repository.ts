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
}
