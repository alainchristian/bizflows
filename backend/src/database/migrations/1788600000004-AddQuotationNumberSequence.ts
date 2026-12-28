import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Brings quotations onto the same concurrency-safe `SELECT ... FOR UPDATE`
 * numbering mechanism used by invoices and credit notes (Step 9), replacing
 * the racy `MAX(number)+1` JS scan. Backfills existing organizations so the
 * next reserved quotation number is strictly greater than any existing quote.
 */
export class AddQuotationNumberSequence1788600000004 implements MigrationInterface {
  name = 'AddQuotationNumberSequence1788600000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "quotation_number_next" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(`
      UPDATE "organization_settings" AS os
      SET "quotation_number_next" = COALESCE(
        (SELECT MAX(q."number") FROM "quotations" q WHERE q."organization_id" = os."organization_id"),
        0
      ) + 1
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "quotation_number_next"`,
    );
  }
}
