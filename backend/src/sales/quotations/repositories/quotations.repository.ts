import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../../common/tenant-context/tenant-context.store.js';
import { Quotation } from '../entities/quotation.entity.js';

@Injectable()
export class QuotationsRepository extends TenantScopedRepository<Quotation> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(Quotation, tenantContextStore);
  }

  listForCurrentOrganization(): Promise<Quotation[]> {
    return this.find({ order: { createdAt: 'DESC' } });
  }

  findByIdInCurrentOrganization(id: string): Promise<Quotation | null> {
    return this.findOne({ where: { id } });
  }

  /**
   * Acquires a row-level `FOR UPDATE` lock on a quotation for the lifetime of
   * the current request's transaction, serializing concurrent issue/send/edit/
   * transition requests.
   */
  findByIdForUpdate(id: string): Promise<Quotation | null> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    return this.tenantContextStore
      .getRepository(Quotation)
      .createQueryBuilder('quotation')
      .setLock('pessimistic_write')
      .where('quotation.id = :id', { id })
      .andWhere('quotation.organizationId = :organizationId', { organizationId })
      .getOne();
  }

  async wasEmailedInOrAfterCurrentTransaction(id: string): Promise<boolean> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    const rows = (await this.tenantContextStore.getRepository(Quotation).query(
      `SELECT (
         "emailed_at" IS NOT NULL
         AND (
           "emailed_at" >= transaction_timestamp()
           OR "emailed_at" >= $3::timestamptz
         )
       ) AS "raced"
       FROM "quotations"
       WHERE "id" = $1 AND "organization_id" = $2`,
      [id, organizationId, this.tenantContextStore.requestStartedAt],
    )) as Array<{ raced: boolean }>;
    return Boolean(rows[0]?.raced);
  }

  async stampEmailedAtNow(id: string): Promise<Date> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    const raw = (await this.tenantContextStore.getRepository(Quotation).query(
      `UPDATE "quotations"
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
