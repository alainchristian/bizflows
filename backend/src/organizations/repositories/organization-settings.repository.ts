import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { OrganizationSettings } from '../entities/organization-settings.entity.js';

@Injectable()
export class OrganizationSettingsRepository extends TenantScopedRepository<OrganizationSettings> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(OrganizationSettings, tenantContextStore);
  }

  findForCurrentOrganization(): Promise<OrganizationSettings | null> {
    return this.findOne({ where: {} });
  }

  /**
   * Atomically reserves the next sequential invoice number for the
   * current organization -- see docs/architecture/invoicing.md for why a
   * locked counter row (not `MAX(number)+1`) is the concurrency-safe
   * mechanism.
   *
   * `SELECT ... FOR UPDATE` (`.setLock('pessimistic_write')`) requires a
   * `.createQueryBuilder()`, which `TenantScopedRepository` deliberately
   * doesn't expose (CLAUDE.md rule 3) -- scoped by hand here via
   * `tenantContextStore.getRepository()` + an explicit `organizationId`
   * match, exactly as that rule prescribes. The lock is held on the row
   * for the lifetime of the CURRENT REQUEST'S OWN transaction (every
   * request already runs inside one, opened by `TenantContextMiddleware`
   * and committed only after the handler returns) -- so a second,
   * concurrent request reserving a number for the same organization
   * genuinely blocks at the database until the first commits, then reads
   * the already-incremented value. No new locking primitive is being
   * introduced; this reuses the per-request-transaction architecture
   * that's already there.
   */
  async reserveNextInvoiceNumber(): Promise<{ number: number; prefix: string }> {
    const settings = await this.lockCurrentOrganizationSettings();
    await this.tenantContextStore
      .getRepository(OrganizationSettings)
      .update({ id: settings.id }, { invoiceNumberNext: settings.invoiceNumberNext + 1 });
    return { number: settings.invoiceNumberNext, prefix: settings.invoiceNumberPrefix };
  }

  /** Same mechanism as `reserveNextInvoiceNumber`, for credit notes' own sequence. */
  async reserveNextCreditNoteNumber(): Promise<number> {
    const settings = await this.lockCurrentOrganizationSettings();
    await this.tenantContextStore
      .getRepository(OrganizationSettings)
      .update({ id: settings.id }, { creditNoteNumberNext: settings.creditNoteNumberNext + 1 });
    return settings.creditNoteNumberNext;
  }

  /** Same concurrency-safe `FOR UPDATE` counter for quotations (Step 10c). */
  async reserveNextQuotationNumber(): Promise<number> {
    const settings = await this.lockCurrentOrganizationSettings();
    await this.tenantContextStore
      .getRepository(OrganizationSettings)
      .update({ id: settings.id }, { quotationNumberNext: settings.quotationNumberNext + 1 });
    return settings.quotationNumberNext;
  }

  private async lockCurrentOrganizationSettings(): Promise<OrganizationSettings> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    return this.tenantContextStore
      .getRepository(OrganizationSettings)
      .createQueryBuilder('settings')
      .setLock('pessimistic_write')
      .where('settings.organizationId = :organizationId', { organizationId })
      .getOneOrFail();
  }
}
