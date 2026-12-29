import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds composite indexes tailored to Step 11 reporting aggregations:
 * - invoices (organization_id, status, due_date) -> receivables, overdue, aging
 * - invoices (organization_id, status, sent_at, created_at) -> revenue & overview date ranges
 * - payments (organization_id, status, paid_at) -> collections trends & method breakdowns
 * - payments (organization_id, invoice_id, status) -> per-invoice net-paid subqueries
 * - invoice_items (organization_id, tax_rule_id) -> tax category breakdowns
 */
export class AddReportingIndexes1788600000006 implements MigrationInterface {
  name = 'AddReportingIndexes1788600000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_invoices_org_status_due_date" ON "invoices" ("organization_id", "status", "due_date")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_invoices_org_status_sent_at" ON "invoices" ("organization_id", "status", "sent_at", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_payments_org_status_paid_at" ON "payments" ("organization_id", "status", "paid_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_payments_org_invoice_status" ON "payments" ("organization_id", "invoice_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_invoice_items_org_tax_rule" ON "invoice_items" ("organization_id", "tax_rule_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_invoice_items_org_tax_rule"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_payments_org_invoice_status"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_payments_org_status_paid_at"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_invoices_org_status_sent_at"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_invoices_org_status_due_date"`);
  }
}
