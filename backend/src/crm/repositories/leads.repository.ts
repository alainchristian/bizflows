import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { Lead } from '../entities/lead.entity.js';

@Injectable()
export class LeadsRepository extends TenantScopedRepository<Lead> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(Lead, tenantContextStore);
  }

  listForCurrentOrganization(): Promise<Lead[]> {
    return this.find({ order: { createdAt: 'DESC' } });
  }

  findByIdInCurrentOrganization(id: string): Promise<Lead | null> {
    return this.findOne({ where: { id } });
  }

  /**
   * Acquires a row-level `FOR UPDATE` lock on a lead for the lifetime of the
   * current request's transaction, serializing concurrent convert/edit calls so
   * two conversions cannot create duplicate customers and an edit cannot slip
   * past conversion without being reflected on the created customer.
   */
  findByIdForUpdate(id: string): Promise<Lead | null> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    return this.tenantContextStore
      .getRepository(Lead)
      .createQueryBuilder('lead')
      .setLock('pessimistic_write')
      .where('lead.id = :id', { id })
      .andWhere('lead.organizationId = :organizationId', { organizationId })
      .getOne();
  }
}
