import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../../common/tenant-context/tenant-context.store.js';
import { QuotationItem } from '../entities/quotation-item.entity.js';

@Injectable()
export class QuotationItemsRepository extends TenantScopedRepository<QuotationItem> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(QuotationItem, tenantContextStore);
  }

  listForQuotation(quotationId: string): Promise<QuotationItem[]> {
    return this.find({ where: { quotationId }, order: { position: 'ASC' } });
  }

  /**
   * Deletes every item belonging to `quotationId`, used when replacing a
   * draft's line items wholesale (an item's identity doesn't matter to the
   * caller, only the resulting set does). Safe despite not going through
   * `TenantScopedRepository` (which has no delete method, per CLAUDE.md
   * rule 3): the ids being deleted were themselves just read back via
   * `listForQuotation`, i.e. already filtered to the current organization,
   * so this can only ever delete rows this request was already allowed to
   * see.
   */
  async deleteAllForQuotation(quotationId: string): Promise<void> {
    const items = await this.listForQuotation(quotationId);
    if (items.length === 0) {
      return;
    }
    await this.tenantContextStore
      .getRepository(QuotationItem)
      .delete(items.map((item) => item.id));
  }
}
