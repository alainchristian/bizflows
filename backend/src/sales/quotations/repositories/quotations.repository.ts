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

  wasEmailedSinceRequestStart(id: string): boolean {
    return this.tenantContextStore.wasDocumentEmailedSinceRequestStart(`quotation:${id}`);
  }

  recordEmailed(id: string): void {
    this.tenantContextStore.recordDocumentEmailed(`quotation:${id}`);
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

  async listUnseenCustomerAnswers(limit = 20): Promise<{
    totalCount: number;
    rows: Array<{
      id: string;
      number: number;
      customerName: string;
      status: 'accepted' | 'rejected';
      responderName: string | null;
      responseReason: string | null;
      respondedAt: Date;
      totalAmount: number;
      currencyCode: string;
    }>;
  }> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }

    const manager = this.tenantContextStore.manager;
    const countRows = (await manager.query(
      `SELECT COUNT(*)::int AS total_count
         FROM "quotations" q
        WHERE q."organization_id" = $1
          AND q."response_source" = 'share_link'
          AND q."response_seen_at" IS NULL
          AND q."status" IN ('accepted', 'rejected')`,
      [organizationId],
    )) as Array<{ total_count: number | string }>;
    const totalCount = Number(countRows[0]?.total_count ?? 0);

    if (totalCount === 0) {
      return { totalCount: 0, rows: [] };
    }

    const dataRows = (await manager.query(
      `SELECT q."id",
              q."number",
              c."name" AS customer_name,
              q."status",
              q."responder_name",
              q."response_reason",
              q."responded_at",
              q."total_amount",
              q."currency_code"
         FROM "quotations" q
         INNER JOIN "customers" c
           ON c."id" = q."customer_id"
          AND c."organization_id" = q."organization_id"
        WHERE q."organization_id" = $1
          AND q."response_source" = 'share_link'
          AND q."response_seen_at" IS NULL
          AND q."status" IN ('accepted', 'rejected')
        ORDER BY q."responded_at" DESC, q."id" DESC
        LIMIT $2`,
      [organizationId, limit],
    )) as Array<{
      id: string;
      number: number;
      customer_name: string;
      status: 'accepted' | 'rejected';
      responder_name: string | null;
      response_reason: string | null;
      responded_at: Date | string;
      total_amount: number | string;
      currency_code: string;
    }>;

    return {
      totalCount,
      rows: dataRows.map((r) => ({
        id: r.id,
        number: Number(r.number),
        customerName: r.customer_name,
        status: r.status,
        responderName: r.responder_name,
        responseReason: r.response_reason,
        respondedAt: r.responded_at instanceof Date ? r.responded_at : new Date(r.responded_at),
        totalAmount: Number(r.total_amount),
        currencyCode: r.currency_code,
      })),
    };
  }

  async markResponseSeenAtomically(
    id: string,
    seenByUserId: string,
  ): Promise<{ seenAt: Date; seenByUserId: string } | null> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }

    const raw = (await this.tenantContextStore.manager.query(
      `UPDATE "quotations"
          SET "response_seen_at" = now(),
              "response_seen_by_user_id" = $1,
              "updated_at" = now()
        WHERE "id" = $2
          AND "organization_id" = $3
          AND "response_seen_at" IS NULL
      RETURNING "response_seen_at", "response_seen_by_user_id"`,
      [seenByUserId, id, organizationId],
    )) as unknown;
    const rows = (Array.isArray(raw) && Array.isArray(raw[0]) ? raw[0] : raw) as Array<{
      response_seen_at: Date | string;
      response_seen_by_user_id: string;
    }>;
    const row = rows[0];
    if (!row) return null;
    return {
      seenAt:
        row.response_seen_at instanceof Date
          ? row.response_seen_at
          : new Date(row.response_seen_at),
      seenByUserId: row.response_seen_by_user_id,
    };
  }

  async markAllResponsesSeenUpTo(
    upToQuotationId: string,
    seenByUserId: string,
  ): Promise<number> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }

    // Compare directly against ref.responded_at inside PostgreSQL so full
    // microsecond precision is preserved (never round-tripped through JS Date).
    const raw = (await this.tenantContextStore.manager.query(
      `UPDATE "quotations" q
          SET "response_seen_at" = now(),
              "response_seen_by_user_id" = $1,
              "updated_at" = now()
         FROM "quotations" ref
        WHERE ref."id" = $3
          AND ref."organization_id" = $2
          AND q."organization_id" = $2
          AND q."response_source" = 'share_link'
          AND q."status" IN ('accepted', 'rejected')
          AND q."response_seen_at" IS NULL
          AND (q."responded_at", q."id") <= (ref."responded_at", ref."id")
      RETURNING q."id"`,
      [seenByUserId, organizationId, upToQuotationId],
    )) as unknown;
    const rows = (Array.isArray(raw) && Array.isArray(raw[0]) ? raw[0] : raw) as Array<{
      id: string;
    }>;
    return rows.length;
  }
}
