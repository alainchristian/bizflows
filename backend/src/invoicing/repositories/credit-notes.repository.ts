import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { CreditNote } from '../entities/credit-note.entity.js';

@Injectable()
export class CreditNotesRepository extends TenantScopedRepository<CreditNote> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(CreditNote, tenantContextStore);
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

  async sumForInvoice(invoiceId: string): Promise<number> {
    const map = await this.sumByInvoiceIds([invoiceId]);
    return map.get(invoiceId) ?? 0;
  }

  async sumByInvoiceIds(invoiceIds: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (invoiceIds.length === 0) {
      return result;
    }

    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }

    const rows = await this.tenantContextStore
      .getRepository(CreditNote)
      .createQueryBuilder('creditNote')
      .select('creditNote.invoiceId', 'invoiceId')
      .addSelect('COALESCE(SUM(creditNote.amount), 0)', 'totalCredited')
      .where('creditNote.organizationId = :organizationId', { organizationId })
      .andWhere('creditNote.invoiceId IN (:...invoiceIds)', { invoiceIds })
      .groupBy('creditNote.invoiceId')
      .getRawMany<{ invoiceId: string; totalCredited: string }>();

    for (const row of rows) {
      result.set(row.invoiceId, Number(row.totalCredited ?? 0));
    }
    return result;
  }
}
