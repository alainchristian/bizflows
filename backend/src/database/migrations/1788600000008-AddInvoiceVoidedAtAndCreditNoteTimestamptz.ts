import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 1. Adds `voided_at` (TIMESTAMPTZ) to `invoices` and backfills existing void
 *    invoices from `audit_logs` so historical `asOf` receivable reports know
 *    whether an invoice was already void on a past date.
 * 2. Converts `credit_notes.created_at` from `TIMESTAMP` (without time zone)
 *    to `TIMESTAMP WITH TIME ZONE` so UTC day-boundary comparisons are immune
 *    to the PostgreSQL server's local time zone.
 */
export class AddInvoiceVoidedAtAndCreditNoteTimestamptz1788600000008
  implements MigrationInterface
{
  name = 'AddInvoiceVoidedAtAndCreditNoteTimestamptz1788600000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoices" ADD COLUMN "voided_at" TIMESTAMP WITH TIME ZONE`,
    );

    await queryRunner.query(`
      UPDATE "invoices" i
      SET "voided_at" = sub."voided_at"
      FROM (
        SELECT "entity_id", MAX("created_at")::timestamptz AS "voided_at"
        FROM "audit_logs"
        WHERE "entity_type" = 'invoice'
          AND "action" = 'invoice.status_changed'
          AND "new_value"->>'status' = 'void'
        GROUP BY "entity_id"
      ) sub
      WHERE i."id" = sub."entity_id"
        AND i."status" = 'void'
        AND i."voided_at" IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "credit_notes"
      ALTER COLUMN "created_at" TYPE TIMESTAMP WITH TIME ZONE
      USING "created_at"::timestamptz
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "credit_notes"
      ALTER COLUMN "created_at" TYPE TIMESTAMP WITHOUT TIME ZONE
      USING "created_at"::timestamp
    `);

    await queryRunner.query(`ALTER TABLE "invoices" DROP COLUMN "voided_at"`);
  }
}
