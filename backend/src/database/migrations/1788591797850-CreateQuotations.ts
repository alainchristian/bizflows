import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateQuotations1788591797850 implements MigrationInterface {
  name = 'CreateQuotations1788591797850';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."quotations_status_enum" AS ENUM('draft', 'sent', 'accepted', 'rejected', 'expired')`);
    await queryRunner.query(`CREATE TABLE "quotations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "organization_id" uuid NOT NULL, "number" integer NOT NULL, "customer_id" uuid NOT NULL, "status" "public"."quotations_status_enum" NOT NULL DEFAULT 'draft', "currency_code" character(3) NOT NULL, "subtotal_amount" bigint NOT NULL, "tax_total_amount" bigint NOT NULL, "total_amount" bigint NOT NULL, "valid_until" date, "notes" character varying, "pdf_storage_key" character varying, "sent_at" TIMESTAMP WITH TIME ZONE, "responded_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_quotations" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_quotations_organization" ON "quotations" ("organization_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_quotations_customer" ON "quotations" ("customer_id")`);
    // A quotation's number is sequential per organization ("Q-0001", ...),
    // assigned in the service from MAX(number)+1 within the request's own
    // transaction (TenantScopedRepository has no atomic increment) -- this
    // unique index is the actual safety net against a race producing a
    // duplicate, acceptable at MVP scale/concurrency. See
    // QuotationsRepository.nextNumber.
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_quotations_org_number" ON "quotations" ("organization_id", "number")`);

    await queryRunner.query(`CREATE TABLE "quotation_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "organization_id" uuid NOT NULL, "quotation_id" uuid NOT NULL, "catalog_item_id" uuid NOT NULL, "position" integer NOT NULL, "name" character varying NOT NULL, "description" character varying, "quantity" integer NOT NULL, "unit_price_amount" bigint NOT NULL, "line_amount" bigint NOT NULL, "tax_rule_id" uuid, "tax_rule_name" character varying, "tax_rate_basis_points" integer NOT NULL DEFAULT 0, "tax_is_inclusive" boolean NOT NULL DEFAULT false, "line_taxable_amount" bigint NOT NULL, "line_tax_amount" bigint NOT NULL, "line_total_amount" bigint NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_quotation_items" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_quotation_items_organization" ON "quotation_items" ("organization_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_quotation_items_quotation" ON "quotation_items" ("quotation_id")`);

    // Foreign keys. RESTRICT everywhere per CLAUDE.md's money/financial-data
    // rule -- a quotation_items row references catalog_items/tax_rules only
    // for traceability (every priced/tax field is snapshotted, see the
    // entity's own doc comment), so those tables can never cascade-delete
    // a quotation out from under a customer's copy of it. There is no
    // delete path for catalog_items/tax_rules yet anyway (only
    // deactivation), so RESTRICT is a no-op today and a safety net later.
    await queryRunner.query(`ALTER TABLE "quotations" ADD CONSTRAINT "FK_quotations_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "quotations" ADD CONSTRAINT "FK_quotations_customer" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "quotation_items" ADD CONSTRAINT "FK_quotation_items_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "quotation_items" ADD CONSTRAINT "FK_quotation_items_quotation" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "quotation_items" ADD CONSTRAINT "FK_quotation_items_catalog_item" FOREIGN KEY ("catalog_item_id") REFERENCES "catalog_items"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "quotation_items" ADD CONSTRAINT "FK_quotation_items_tax_rule" FOREIGN KEY ("tax_rule_id") REFERENCES "tax_rules"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

    // --- Row-Level Security ---------------------------------------------
    // Same strict single-org convention as every other tenant table.
    for (const table of ['quotations', 'quotation_items']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`
        CREATE POLICY "${table}_isolation" ON "${table}"
        USING ("organization_id"::text = current_setting('app.current_org_id', true))
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY "quotation_items_isolation" ON "quotation_items"`);
    await queryRunner.query(`DROP POLICY "quotations_isolation" ON "quotations"`);

    await queryRunner.query(`ALTER TABLE "quotation_items" DROP CONSTRAINT "FK_quotation_items_tax_rule"`);
    await queryRunner.query(`ALTER TABLE "quotation_items" DROP CONSTRAINT "FK_quotation_items_catalog_item"`);
    await queryRunner.query(`ALTER TABLE "quotation_items" DROP CONSTRAINT "FK_quotation_items_quotation"`);
    await queryRunner.query(`ALTER TABLE "quotation_items" DROP CONSTRAINT "FK_quotation_items_organization"`);
    await queryRunner.query(`ALTER TABLE "quotations" DROP CONSTRAINT "FK_quotations_customer"`);
    await queryRunner.query(`ALTER TABLE "quotations" DROP CONSTRAINT "FK_quotations_organization"`);

    await queryRunner.query(`DROP INDEX "public"."IDX_quotation_items_quotation"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_quotation_items_organization"`);
    await queryRunner.query(`DROP TABLE "quotation_items"`);

    await queryRunner.query(`DROP INDEX "public"."UQ_quotations_org_number"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_quotations_customer"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_quotations_organization"`);
    await queryRunner.query(`DROP TABLE "quotations"`);
    await queryRunner.query(`DROP TYPE "public"."quotations_status_enum"`);
  }
}
