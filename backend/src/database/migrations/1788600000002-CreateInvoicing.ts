import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInvoicing1788600000002 implements MigrationInterface {
  name = 'CreateInvoicing1788600000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "credit_note_number_next" integer NOT NULL DEFAULT 1`,
    );

    await queryRunner.query(`CREATE TYPE "public"."invoices_status_enum" AS ENUM('draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void')`);
    await queryRunner.query(`CREATE TABLE "invoices" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "organization_id" uuid NOT NULL, "number" integer NOT NULL, "number_prefix" character varying NOT NULL, "customer_id" uuid NOT NULL, "quotation_id" uuid, "status" "public"."invoices_status_enum" NOT NULL DEFAULT 'draft', "currency_code" character(3) NOT NULL, "subtotal_amount" bigint NOT NULL, "tax_total_amount" bigint NOT NULL, "total_amount" bigint NOT NULL, "due_date" date NOT NULL, "notes" character varying, "pdf_storage_key" character varying, "sent_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_invoices" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_invoices_organization" ON "invoices" ("organization_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_invoices_customer" ON "invoices" ("customer_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_invoices_org_number" ON "invoices" ("organization_id", "number")`);
    // Enforces "converting the same quotation twice never creates a second
    // invoice" at the database layer too, not just via
    // InvoicesService.convertFromQuotation's own lookup-first check.
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_invoices_quotation" ON "invoices" ("quotation_id") WHERE "quotation_id" IS NOT NULL`);

    await queryRunner.query(`CREATE TABLE "invoice_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "organization_id" uuid NOT NULL, "invoice_id" uuid NOT NULL, "catalog_item_id" uuid NOT NULL, "position" integer NOT NULL, "name" character varying NOT NULL, "description" character varying, "quantity" integer NOT NULL, "unit_price_amount" bigint NOT NULL, "line_amount" bigint NOT NULL, "tax_rule_id" uuid, "tax_rule_name" character varying, "tax_rate_basis_points" integer NOT NULL DEFAULT 0, "tax_is_inclusive" boolean NOT NULL DEFAULT false, "line_taxable_amount" bigint NOT NULL, "line_tax_amount" bigint NOT NULL, "line_total_amount" bigint NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_invoice_items" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_invoice_items_organization" ON "invoice_items" ("organization_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_invoice_items_invoice" ON "invoice_items" ("invoice_id")`);

    await queryRunner.query(`CREATE TABLE "credit_notes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "organization_id" uuid NOT NULL, "invoice_id" uuid NOT NULL, "number" integer NOT NULL, "currency_code" character(3) NOT NULL, "amount" bigint NOT NULL, "reason" character varying NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_credit_notes" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_credit_notes_organization" ON "credit_notes" ("organization_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_credit_notes_invoice" ON "credit_notes" ("invoice_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_credit_notes_org_number" ON "credit_notes" ("organization_id", "number")`);

    // Foreign keys. RESTRICT everywhere -- see CreateQuotations for the
    // identical rationale (a row here references catalog_items/tax_rules
    // only for traceability; every priced/tax field is snapshotted).
    await queryRunner.query(`ALTER TABLE "invoices" ADD CONSTRAINT "FK_invoices_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "invoices" ADD CONSTRAINT "FK_invoices_customer" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "invoices" ADD CONSTRAINT "FK_invoices_quotation" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "invoice_items" ADD CONSTRAINT "FK_invoice_items_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "invoice_items" ADD CONSTRAINT "FK_invoice_items_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "invoice_items" ADD CONSTRAINT "FK_invoice_items_catalog_item" FOREIGN KEY ("catalog_item_id") REFERENCES "catalog_items"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "invoice_items" ADD CONSTRAINT "FK_invoice_items_tax_rule" FOREIGN KEY ("tax_rule_id") REFERENCES "tax_rules"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "credit_notes" ADD CONSTRAINT "FK_credit_notes_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "credit_notes" ADD CONSTRAINT "FK_credit_notes_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

    // --- Row-Level Security ---------------------------------------------
    for (const table of ['invoices', 'invoice_items', 'credit_notes']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`
        CREATE POLICY "${table}_isolation" ON "${table}"
        USING ("organization_id"::text = current_setting('app.current_org_id', true))
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['credit_notes', 'invoice_items', 'invoices']) {
      await queryRunner.query(`DROP POLICY "${table}_isolation" ON "${table}"`);
    }

    await queryRunner.query(`ALTER TABLE "credit_notes" DROP CONSTRAINT "FK_credit_notes_invoice"`);
    await queryRunner.query(`ALTER TABLE "credit_notes" DROP CONSTRAINT "FK_credit_notes_organization"`);
    await queryRunner.query(`ALTER TABLE "invoice_items" DROP CONSTRAINT "FK_invoice_items_tax_rule"`);
    await queryRunner.query(`ALTER TABLE "invoice_items" DROP CONSTRAINT "FK_invoice_items_catalog_item"`);
    await queryRunner.query(`ALTER TABLE "invoice_items" DROP CONSTRAINT "FK_invoice_items_invoice"`);
    await queryRunner.query(`ALTER TABLE "invoice_items" DROP CONSTRAINT "FK_invoice_items_organization"`);
    await queryRunner.query(`ALTER TABLE "invoices" DROP CONSTRAINT "FK_invoices_quotation"`);
    await queryRunner.query(`ALTER TABLE "invoices" DROP CONSTRAINT "FK_invoices_customer"`);
    await queryRunner.query(`ALTER TABLE "invoices" DROP CONSTRAINT "FK_invoices_organization"`);

    await queryRunner.query(`DROP INDEX "public"."IDX_credit_notes_invoice"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_credit_notes_organization"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_credit_notes_org_number"`);
    await queryRunner.query(`DROP TABLE "credit_notes"`);

    await queryRunner.query(`DROP INDEX "public"."IDX_invoice_items_invoice"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_invoice_items_organization"`);
    await queryRunner.query(`DROP TABLE "invoice_items"`);

    await queryRunner.query(`DROP INDEX "public"."UQ_invoices_quotation"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_invoices_org_number"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_invoices_customer"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_invoices_organization"`);
    await queryRunner.query(`DROP TABLE "invoices"`);
    await queryRunner.query(`DROP TYPE "public"."invoices_status_enum"`);

    await queryRunner.query(`ALTER TABLE "organization_settings" DROP COLUMN "credit_note_number_next"`);
  }
}
