import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds cancellation support to `subscription_payments`:
 * - Stores the subscription's pre-payment state (`previous_plan_code`,
 *   `previous_paid_until`, `previous_free_chosen_at`) on newly recorded payments
 *   so cancelling the latest active payment restores the subscription exactly.
 * - Stores cancellation metadata (`cancelled_at`, `cancelled_by_platform_user_id`,
 *   `cancellation_reason`).
 * - Replaces the reference unique index with a partial unique index
 *   (`WHERE cancelled_at IS NULL`) so a cancelled payment's reference can be
 *   reused while remaining unique among active payments.
 * - Updates the append-only trigger so DELETE is still forbidden and UPDATE is
 *   permitted ONLY for a one-time active -> cancelled transition that leaves
 *   every other column untouched.
 * - Grants `bizflow_platform` column-scoped UPDATE on only the three
 *   cancellation columns. `bizflow_app` and `bizflow_system` retain zero access.
 */
export class AddSubscriptionPaymentCancellation1788600000015 implements MigrationInterface {
  name = 'AddSubscriptionPaymentCancellation1788600000015';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "subscription_payments"
        ADD COLUMN "previous_plan_code" "public"."plan_code_enum",
        ADD COLUMN "previous_paid_until" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "previous_free_chosen_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "cancelled_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "cancelled_by_platform_user_id" uuid,
        ADD COLUMN "cancellation_reason" character varying(500)
    `);

    await queryRunner.query(`
      ALTER TABLE "subscription_payments"
        ADD CONSTRAINT "FK_subscription_payments_cancelled_by"
          FOREIGN KEY ("cancelled_by_platform_user_id")
          REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        ADD CONSTRAINT "CHK_subscription_payments_cancellation_consistency"
          CHECK (
            (
              "cancelled_at" IS NULL
              AND "cancelled_by_platform_user_id" IS NULL
              AND "cancellation_reason" IS NULL
            )
            OR (
              "cancelled_at" IS NOT NULL
              AND "cancelled_by_platform_user_id" IS NOT NULL
              AND "cancellation_reason" IS NOT NULL
              AND length(trim("cancellation_reason")) >= 1
            )
          )
    `);

    // Replace full unique index with partial unique index over active (non-cancelled) payments
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_subscription_payments_org_reference"`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_subscription_payments_org_reference_active"
      ON "subscription_payments" ("organization_id", lower(trim("reference")))
      WHERE "cancelled_at" IS NULL
    `);

    // Keep subscription_payments append-only for everything except one-time cancellation marking
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "public"."reject_subscription_payment_mutation"()
      RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'subscription_payments is append-only: DELETE is not permitted';
        END IF;

        IF TG_OP = 'UPDATE' THEN
          IF OLD.cancelled_at IS NULL
             AND NEW.cancelled_at IS NOT NULL
             AND NEW.cancelled_by_platform_user_id IS NOT NULL
             AND NEW.cancellation_reason IS NOT NULL
             AND NEW.id IS NOT DISTINCT FROM OLD.id
             AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
             AND NEW.plan_code IS NOT DISTINCT FROM OLD.plan_code
             AND NEW.currency IS NOT DISTINCT FROM OLD.currency
             AND NEW.amount IS NOT DISTINCT FROM OLD.amount
             AND NEW.months IS NOT DISTINCT FROM OLD.months
             AND NEW.method IS NOT DISTINCT FROM OLD.method
             AND NEW.reference IS NOT DISTINCT FROM OLD.reference
             AND NEW.period_start IS NOT DISTINCT FROM OLD.period_start
             AND NEW.period_end IS NOT DISTINCT FROM OLD.period_end
             AND NEW.recorded_by_platform_user_id IS NOT DISTINCT FROM OLD.recorded_by_platform_user_id
             AND NEW.recorded_at IS NOT DISTINCT FROM OLD.recorded_at
             AND NEW.previous_plan_code IS NOT DISTINCT FROM OLD.previous_plan_code
             AND NEW.previous_paid_until IS NOT DISTINCT FROM OLD.previous_paid_until
             AND NEW.previous_free_chosen_at IS NOT DISTINCT FROM OLD.previous_free_chosen_at
          THEN
            RETURN NEW;
          END IF;

          RAISE EXCEPTION 'subscription_payments is append-only: only one-time cancellation marking is permitted';
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    // Column-scoped UPDATE grant for bizflow_platform on cancellation fields only
    await queryRunner.query(`
      GRANT UPDATE ("cancelled_at", "cancelled_by_platform_user_id", "cancellation_reason")
      ON TABLE "subscription_payments" TO bizflow_platform
    `);

    // Explicitly ensure bizflow_app and bizflow_system have zero privileges
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "subscription_payments" FROM PUBLIC, bizflow_app, bizflow_system`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      REVOKE UPDATE ("cancelled_at", "cancelled_by_platform_user_id", "cancellation_reason")
      ON TABLE "subscription_payments" FROM bizflow_platform
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "public"."reject_subscription_payment_mutation"()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'subscription_payments is append-only: % is not permitted', TG_OP;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_subscription_payments_org_reference_active"`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_subscription_payments_org_reference"
      ON "subscription_payments" ("organization_id", lower(trim("reference")))
    `);

    await queryRunner.query(`
      ALTER TABLE "subscription_payments"
        DROP CONSTRAINT IF EXISTS "CHK_subscription_payments_cancellation_consistency",
        DROP CONSTRAINT IF EXISTS "FK_subscription_payments_cancelled_by"
    `);

    await queryRunner.query(`
      ALTER TABLE "subscription_payments"
        DROP COLUMN IF EXISTS "cancellation_reason",
        DROP COLUMN IF EXISTS "cancelled_by_platform_user_id",
        DROP COLUMN IF EXISTS "cancelled_at",
        DROP COLUMN IF EXISTS "previous_free_chosen_at",
        DROP COLUMN IF EXISTS "previous_paid_until",
        DROP COLUMN IF EXISTS "previous_plan_code"
    `);
  }
}
