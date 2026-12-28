import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { CreditNote } from '../entities/credit-note.entity.js';

@Injectable()
export class CreditNotesRepository extends TenantScopedRepository<CreditNote> {
  constructor(tenantContext: TenantContextStore) {
    super(CreditNote, tenantContext);
  }

  listForCurrentOrganization(): Promise<CreditNote[]> {
    return this.find({ order: { createdAt: 'DESC' } });
  }

  findByIdInCurrentOrganization(id: string): Promise<CreditNote | null> {
    return this.findOne({ where: { id } });
  }

  listForInvoice(invoiceId: string): Promise<CreditNote[]> {
    return this.find({ where: { invoiceId }, order: { createdAt: 'DESC' } });
  }
}
