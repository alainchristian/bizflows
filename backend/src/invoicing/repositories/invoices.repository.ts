import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { Invoice } from '../entities/invoice.entity.js';

@Injectable()
export class InvoicesRepository extends TenantScopedRepository<Invoice> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(Invoice, tenantContextStore);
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

  /**
   * Acquires a row-level `FOR UPDATE` lock on an invoice for the lifetime of
   * the current request's transaction, preventing concurrent payment requests
   * from racing past the remaining-balance check and overpaying. Scoped by
   * hand with `organizationId` per CLAUDE.md rule 3.
   */
  findByIdForUpdate(id: string): Promise<Invoice | null> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    return this.tenantContextStore
      .getRepository(Invoice)
      .createQueryBuilder('invoice')
      .setLock('pessimistic_write')
      .where('invoice.id = :id', { id })
      .andWhere('invoice.organizationId = :organizationId', { organizationId })
      .getOne();
  }

  wasEmailedSinceRequestStart(id: string): boolean {
    return this.tenantContextStore.wasDocumentEmailedSinceRequestStart(`invoice:${id}`);
  }

  recordEmailed(id: string): void {
    this.tenantContextStore.recordDocumentEmailed(`invoice:${id}`);
  }

  /**
   * Stamps `emailed_at = clock_timestamp()` using the database clock so
   * sequential re-sends always advance `emailed_at` monotonically without
   * relying on the application server's clock.
   */
  async stampEmailedAtNow(id: string): Promise<Date> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    const raw = (await this.tenantContextStore.getRepository(Invoice).query(
      `UPDATE "invoices"
          SET "emailed_at" = clock_timestamp(), "updated_at" = now()
        WHERE "id" = $1 AND "organization_id" = $2
      RETURNING "emailed_at"`,
      [id, organizationId],
    )) as unknown;
    const rows = (Array.isArray(raw) && Array.isArray(raw[0]) ? raw[0] : raw) as Array<{
      emailed_at: Date | string;
    }>;
    return new Date(rows[0].emailed_at);
  }
}
