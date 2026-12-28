import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePayments1788600000003 implements MigrationInterface {
  name = 'CreatePayments1788600000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."payments_method_enum" AS ENUM('bank_transfer', 'cash', 'card', 'check', 'online', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payments_status_enum" AS ENUM('completed', 'refunded')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "organization_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "customer_id" uuid NOT NULL,
        "amount" bigint NOT NULL,
        "currency_code" character(3) NOT NULL,
        "method" "public"."payments_method_enum" NOT NULL DEFAULT 'bank_transfer',
        "status" "public"."payments_status_enum" NOT NULL DEFAULT 'completed',
        "provider" character varying NOT NULL DEFAULT 'manual',
        "provider_reference" character varying,
        "paid_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "notes" character varying,
        "refunded_at" TIMESTAMP WITH TIME ZONE,
        "refund_reason" character varying,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payments" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_payments_amount_positive" CHECK ("amount" > 0)
      )`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_payments_organization" ON "payments" ("organization_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_payments_invoice" ON "payments" ("invoice_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_payments_customer" ON "payments" ("customer_id")`);

    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_payments_organization" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_payments_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_payments_customer" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    // Row-Level Security (mandatory second tenant-isolation layer)
    await queryRunner.query(`ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "payments" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "payments_isolation" ON "payments"
      USING ("organization_id"::text = current_setting('app.current_org_id', true))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY "payments_isolation" ON "payments"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "FK_payments_customer"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "FK_payments_invoice"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "FK_payments_organization"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_payments_customer"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_payments_invoice"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_payments_organization"`);
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP TYPE "public"."payments_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."payments_method_enum"`);
  }
}
