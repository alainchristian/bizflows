import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds business-wide seen tracking for customer share-link quotation responses:
 * - `response_seen_at` (TIMESTAMPTZ, nullable): when someone in the business first marked it seen
 * - `response_seen_by_user_id` (uuid, nullable, FK -> users.id): who first marked it seen
 *
 * Existing share-link answers have `response_seen_at IS NULL`, so they count as new.
 * Staff-recorded answers have `response_source = 'staff'` and are never listed as new.
 */
export class AddQuotationResponseSeenFields1788600000019 implements MigrationInterface {
  name = 'AddQuotationResponseSeenFields1788600000019';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "quotations" ADD "response_seen_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotations" ADD "response_seen_by_user_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotations" ADD CONSTRAINT "FK_quotations_response_seen_by_user" FOREIGN KEY ("response_seen_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_quotations_unseen_share_responses" ON "quotations" ("organization_id", "responded_at" DESC, "id" DESC) WHERE "response_source" = 'share_link' AND "response_seen_at" IS NULL AND "status" IN ('accepted', 'rejected')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_quotations_unseen_share_responses"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotations" DROP CONSTRAINT "FK_quotations_response_seen_by_user"`,
    );
    await queryRunner.query(`ALTER TABLE "quotations" DROP COLUMN "response_seen_by_user_id"`);
    await queryRunner.query(`ALTER TABLE "quotations" DROP COLUMN "response_seen_at"`);
  }
}
