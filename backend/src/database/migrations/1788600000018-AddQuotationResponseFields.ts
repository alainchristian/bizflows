import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds customer/staff response attribution fields to `quotations`:
 * - `response_source`: `'staff' | 'share_link'` (nullable for pre-existing or unanswered rows)
 * - `responder_name`: trimmed plain-text name typed by customer via share link (nullable)
 * - `response_reason`: optional trimmed plain-text decline reason (nullable)
 */
export class AddQuotationResponseFields1788600000018 implements MigrationInterface {
  name = 'AddQuotationResponseFields1788600000018';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."quotation_response_source_enum" AS ENUM('staff', 'share_link')`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotations" ADD "response_source" "public"."quotation_response_source_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotations" ADD "responder_name" character varying(100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotations" ADD "response_reason" character varying(500)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "quotations" DROP COLUMN "response_reason"`);
    await queryRunner.query(`ALTER TABLE "quotations" DROP COLUMN "responder_name"`);
    await queryRunner.query(`ALTER TABLE "quotations" DROP COLUMN "response_source"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."quotation_response_source_enum"`);
  }
}
