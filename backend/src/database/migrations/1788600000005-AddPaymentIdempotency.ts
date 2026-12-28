import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds optional `idempotency_key` to `payments` with a per-organization
 * partial unique index so retried payment requests (via `Idempotency-Key`
 * header or DTO field) never double-record a customer payment.
 */
export class AddPaymentIdempotency1788600000005 implements MigrationInterface {
  name = 'AddPaymentIdempotency1788600000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" ADD "idempotency_key" character varying`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_payments_org_idempotency_key" ON "payments" ("organization_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_payments_org_idempotency_key"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "idempotency_key"`);
  }
}
