import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { InvoiceItem } from '../entities/invoice-item.entity.js';

@Injectable()
export class InvoiceItemsRepository extends TenantScopedRepository<InvoiceItem> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(InvoiceItem, tenantContextStore);
  }

  listForInvoice(invoiceId: string): Promise<InvoiceItem[]> {
    return this.find({ where: { invoiceId }, order: { position: 'ASC' } });
  }

  /** Same reasoning as QuotationItemsRepository.deleteAllForQuotation. */
  async deleteAllForInvoice(invoiceId: string): Promise<void> {
    const items = await this.listForInvoice(invoiceId);
    if (items.length === 0) {
      return;
    }
    await this.tenantContextStore.getRepository(InvoiceItem).delete(items.map((item) => item.id));
  }
}
