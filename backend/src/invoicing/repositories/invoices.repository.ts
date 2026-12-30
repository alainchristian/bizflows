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

  /**
   * Returns true if another concurrent request emailed this invoice while this
   * transaction was already open (and waiting on `FOR UPDATE`), using
   * PostgreSQL's microsecond-resolution `transaction_timestamp()` vs the
   * committed `emailed_at` stamped with `clock_timestamp()`.
   */
  async wasEmailedInOrAfterCurrentTransaction(id: string): Promise<boolean> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    const rows = (await this.tenantContextStore.getRepository(Invoice).query(
      `SELECT (
         "emailed_at" IS NOT NULL
         AND (
           "emailed_at" >= transaction_timestamp()
           OR "emailed_at" >= $3::timestamptz
         )
       ) AS "raced"
       FROM "invoices"
       WHERE "id" = $1 AND "organization_id" = $2`,
      [id, organizationId, this.tenantContextStore.requestStartedAt],
    )) as Array<{ raced: boolean }>;
    return Boolean(rows[0]?.raced);
  }

  /**
   * Stamps `emailed_at = clock_timestamp()` at the moment the email finishes
   * sending so any concurrent transaction waiting on `FOR UPDATE` sees
   * `emailed_at >= transaction_timestamp()`, while any subsequent sequential
   * request starts with a strictly later `transaction_timestamp()`.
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
