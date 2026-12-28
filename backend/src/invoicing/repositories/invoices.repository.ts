import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { Invoice } from '../entities/invoice.entity.js';

@Injectable()
export class InvoicesRepository extends TenantScopedRepository<Invoice> {
  constructor(tenantContext: TenantContextStore) {
    super(Invoice, tenantContext);
  }

  listForCurrentOrganization(): Promise<Invoice[]> {
    return this.find({ order: { createdAt: 'DESC' } });
  }

  findByIdInCurrentOrganization(id: string): Promise<Invoice | null> {
    return this.findOne({ where: { id } });
  }

  /** Idempotency check for quotation conversion -- see InvoicesService.convertFromQuotation. */
  findByQuotationId(quotationId: string): Promise<Invoice | null> {
    return this.findOne({ where: { quotationId } });
  }
}
