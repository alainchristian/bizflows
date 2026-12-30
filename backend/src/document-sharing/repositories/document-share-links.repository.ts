import { Injectable } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { DocumentShareType } from '../document-share-type.enum.js';
import { DocumentShareLink } from '../entities/document-share-link.entity.js';

export interface ResolvedShareLookup {
  organizationId: string;
  documentType: DocumentShareType;
  documentId: string;
}

@Injectable()
export class DocumentShareLinksRepository extends TenantScopedRepository<DocumentShareLink> {
  constructor(private readonly tenantStore: TenantContextStore) {
    super(DocumentShareLink, tenantStore);
  }

  findActiveForDocument(
    documentType: DocumentShareType,
    documentId: string,
  ): Promise<DocumentShareLink | null> {
    return this.findOne({
      where: {
        documentType,
        documentId,
        revokedAt: IsNull(),
      },
    });
  }

  async createWithLookup(input: {
    documentType: DocumentShareType;
    documentId: string;
    tokenHash: string;
    token: string;
    createdByUserId: string;
  }): Promise<DocumentShareLink> {
    const link = await this.create({
      documentType: input.documentType,
      documentId: input.documentId,
      tokenHash: input.tokenHash,
      token: input.token,
      createdByUserId: input.createdByUserId,
      revokedAt: null,
    });

    await this.tenantStore.manager.query(
      `INSERT INTO "document_share_link_lookups"
         ("share_link_id", "token_hash", "organization_id", "document_type", "document_id")
       VALUES ($1, $2, $3, $4, $5)`,
      [
        link.id,
        link.tokenHash,
        link.organizationId,
        link.documentType,
        link.documentId,
      ],
    );

    return link;
  }

  async revokeLink(link: DocumentShareLink): Promise<DocumentShareLink> {
    const revoked = await this.mergeAndSave(link, {
      revokedAt: new Date(),
      token: null,
    });

    await this.tenantStore.manager.query(
      `DELETE FROM "document_share_link_lookups"
       WHERE "share_link_id" = $1 AND "organization_id" = $2`,
      [link.id, link.organizationId],
    );

    return revoked;
  }

  /**
   * Public token lookup on the normal `bizflow_app` connection with RLS intact.
   * Sets the transaction-local `app.share_token_hash` GUC so RLS on
   * `document_share_link_lookups` exposes at most the single active row whose
   * `token_hash` matches, then returns its routing tuple.
   */
  async resolveLookupByHash(tokenHash: string): Promise<ResolvedShareLookup | null> {
    await this.tenantStore.ensureTransaction();
    await this.tenantStore.manager.query(
      `SELECT set_config('app.share_token_hash', $1, true)`,
      [tokenHash],
    );

    const rows = (await this.tenantStore.manager.query(
      `SELECT "organization_id", "document_type", "document_id"
       FROM "document_share_link_lookups"
       WHERE "token_hash" = $1
       LIMIT 1`,
      [tokenHash],
    )) as Array<{
      organization_id: string;
      document_type: DocumentShareType;
      document_id: string;
    }>;

    const row = rows[0];
    if (!row) {
      return null;
    }

    return {
      organizationId: row.organization_id,
      documentType: row.document_type,
      documentId: row.document_id,
    };
  }

  /**
   * Re-checks that the lookup row for `tokenHash` is still present after
   * acquiring a `FOR UPDATE` lock on the target document, closing any race
   * with a concurrent link revocation.
   */
  async isLookupHashActive(tokenHash: string): Promise<boolean> {
    const rows = (await this.tenantStore.manager.query(
      `SELECT 1 AS ok
       FROM "document_share_link_lookups"
       WHERE "token_hash" = $1
       LIMIT 1`,
      [tokenHash],
    )) as Array<{ ok: number }>;
    return rows.length > 0;
  }
}
