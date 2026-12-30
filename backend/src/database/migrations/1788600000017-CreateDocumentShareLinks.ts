import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates `document_share_links` (RLS-protected per organization, holds the
 * raw token while active so the business can copy it again) and
 * `document_share_link_lookups` (RLS-protected by exact SHA-256 `token_hash`
 * match or active organization, holds NO raw token — only the hash and
 * `(organization_id, document_type, document_id)` routing tuple).
 *
 * Public requests run on `bizflow_app` with full RLS intact:
 * 1. Set `app.share_token_hash` to SHA-256(token) inside the request tx.
 * 2. Query `document_share_link_lookups` by `token_hash` (RLS exposes at most
 *    the single matching active row).
 * 3. Set `app.current_org_id` to the returned `organization_id` so every
 *    downstream query is strictly scoped to that one business.
 */
export class CreateDocumentShareLinks1788600000017 implements MigrationInterface {
  name = 'CreateDocumentShareLinks1788600000017';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."document_share_type_enum" AS ENUM('invoice', 'quotation')`,
    );

    await queryRunner.query(`
      CREATE TABLE "document_share_links" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "organization_id" uuid NOT NULL,
        "document_type" "public"."document_share_type_enum" NOT NULL,
        "document_id" uuid NOT NULL,
        "token_hash" character(64) NOT NULL,
        "token" text,
        "created_by_user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "revoked_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_document_share_links" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_document_share_links_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "FK_document_share_links_organization" FOREIGN KEY ("organization_id")
          REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_document_share_links_created_by_user" FOREIGN KEY ("created_by_user_id")
          REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_document_share_links_org" ON "document_share_links" ("organization_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_document_share_links_active_doc" ON "document_share_links" ("organization_id", "document_type", "document_id") WHERE "revoked_at" IS NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "document_share_links" ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE "document_share_links" FORCE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(`
      CREATE POLICY "document_share_links_isolation" ON "document_share_links"
      FOR ALL TO bizflow_app
      USING ("organization_id"::text = current_setting('app.current_org_id', true))
      WITH CHECK ("organization_id"::text = current_setting('app.current_org_id', true))
    `);

    await queryRunner.query(`
      CREATE TABLE "document_share_link_lookups" (
        "share_link_id" uuid NOT NULL,
        "token_hash" character(64) NOT NULL,
        "organization_id" uuid NOT NULL,
        "document_type" "public"."document_share_type_enum" NOT NULL,
        "document_id" uuid NOT NULL,
        CONSTRAINT "PK_document_share_link_lookups" PRIMARY KEY ("share_link_id"),
        CONSTRAINT "UQ_document_share_link_lookups_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "FK_document_share_link_lookups_share_link" FOREIGN KEY ("share_link_id")
          REFERENCES "document_share_links"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_document_share_link_lookups_organization" FOREIGN KEY ("organization_id")
          REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `ALTER TABLE "document_share_link_lookups" ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE "document_share_link_lookups" FORCE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(`
      CREATE POLICY "document_share_link_lookups_select" ON "document_share_link_lookups"
      FOR SELECT TO bizflow_app
      USING (
        "token_hash" = NULLIF(current_setting('app.share_token_hash', true), '')
        OR "organization_id"::text = current_setting('app.current_org_id', true)
      )
    `);
    await queryRunner.query(`
      CREATE POLICY "document_share_link_lookups_insert" ON "document_share_link_lookups"
      FOR INSERT TO bizflow_app
      WITH CHECK ("organization_id"::text = current_setting('app.current_org_id', true))
    `);
    await queryRunner.query(`
      CREATE POLICY "document_share_link_lookups_update" ON "document_share_link_lookups"
      FOR UPDATE TO bizflow_app
      USING ("organization_id"::text = current_setting('app.current_org_id', true))
      WITH CHECK ("organization_id"::text = current_setting('app.current_org_id', true))
    `);
    await queryRunner.query(`
      CREATE POLICY "document_share_link_lookups_delete" ON "document_share_link_lookups"
      FOR DELETE TO bizflow_app
      USING ("organization_id"::text = current_setting('app.current_org_id', true))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP POLICY IF EXISTS "document_share_link_lookups_delete" ON "document_share_link_lookups"`,
    );
    await queryRunner.query(
      `DROP POLICY IF EXISTS "document_share_link_lookups_update" ON "document_share_link_lookups"`,
    );
    await queryRunner.query(
      `DROP POLICY IF EXISTS "document_share_link_lookups_insert" ON "document_share_link_lookups"`,
    );
    await queryRunner.query(
      `DROP POLICY IF EXISTS "document_share_link_lookups_select" ON "document_share_link_lookups"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "document_share_link_lookups"`);

    await queryRunner.query(
      `DROP POLICY IF EXISTS "document_share_links_isolation" ON "document_share_links"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "public"."UQ_document_share_links_active_doc"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_document_share_links_org"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "document_share_links"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."document_share_type_enum"`);
  }
}
