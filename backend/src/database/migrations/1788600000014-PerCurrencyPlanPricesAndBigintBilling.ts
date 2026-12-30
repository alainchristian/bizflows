import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Replaces fixed RWF/USD columns on `plans` with a per-currency `plan_prices`
 * table (USD default, platform owner can add/remove other currencies), upgrades
 * plan prices and `subscription_payments.amount` to `bigint`, widens
 * `subscription_payments.currency` to any 3-letter ISO code, and adds `'card'`
 * to `subscription_payment_method_enum`.
 *
 * Security model for `plan_prices`:
 * - Default privileges are explicitly revoked from `PUBLIC`, `bizflow_app`,
 *   and `bizflow_system`.
 * - `bizflow_app` and `bizflow_system` receive `SELECT` only.
 * - `bizflow_platform` receives `SELECT, INSERT, UPDATE, DELETE`.
 */
export class PerCurrencyPlanPricesAndBigintBilling1788600000014
  implements MigrationInterface
{
  name = 'PerCurrencyPlanPricesAndBigintBilling1788600000014';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create plan_prices table
    await queryRunner.query(`
      CREATE TABLE "plan_prices" (
        "plan_code" "public"."plan_code_enum" NOT NULL,
        "currency" character(3) NOT NULL,
        "monthly_price" bigint,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_plan_prices" PRIMARY KEY ("plan_code", "currency"),
        CONSTRAINT "FK_plan_prices_plan" FOREIGN KEY ("plan_code")
          REFERENCES "plans"("code") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_plan_prices_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
        CONSTRAINT "CHK_plan_prices_nonneg" CHECK ("monthly_price" IS NULL OR "monthly_price" >= 0)
      )
    `);

    // 2. Migrate existing prices from plans without loss.
    // USD is always present for every plan (even when monthly_price is NULL).
    await queryRunner.query(`
      INSERT INTO "plan_prices" ("plan_code", "currency", "monthly_price", "updated_at")
      SELECT "code", 'USD', "monthly_price_usd"::bigint, "updated_at"
      FROM "plans"
    `);

    await queryRunner.query(`
      INSERT INTO "plan_prices" ("plan_code", "currency", "monthly_price", "updated_at")
      SELECT "code", 'RWF', "monthly_price_rwf"::bigint, "updated_at"
      FROM "plans"
      WHERE "monthly_price_rwf" IS NOT NULL
    `);

    // 3. Drop fixed RWF/USD columns from plans
    await queryRunner.query(`
      ALTER TABLE "plans"
        DROP CONSTRAINT IF EXISTS "CHK_plans_price_rwf_nonneg",
        DROP CONSTRAINT IF EXISTS "CHK_plans_price_usd_nonneg",
        DROP COLUMN "monthly_price_rwf",
        DROP COLUMN "monthly_price_usd"
    `);

    // 4. Upgrade subscription_payments.amount to bigint and widen currency check
    await queryRunner.query(`
      ALTER TABLE "subscription_payments"
        ALTER COLUMN "amount" TYPE bigint,
        DROP CONSTRAINT IF EXISTS "CHK_subscription_payments_currency",
        ADD CONSTRAINT "CHK_subscription_payments_currency" CHECK ("currency" ~ '^[A-Z]{3}$')
    `);

    // 5. Add 'card' to subscription_payment_method_enum
    await queryRunner.query(
      `ALTER TYPE "public"."subscription_payment_method_enum" ADD VALUE IF NOT EXISTS 'card'`,
    );

    // 6. Least-privilege grants on plan_prices (revoke default grants first!)
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "plan_prices" FROM PUBLIC, bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `GRANT SELECT ON TABLE "plan_prices" TO bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "plan_prices" TO bizflow_platform`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 0. Guard against destructive rollback before changing any schema objects.
    const cardPayments = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "subscription_payments" WHERE "method" = 'card'`,
    )) as Array<{ count: number }>;
    if (Number(cardPayments[0]?.count ?? 0) > 0) {
      throw new Error(
        `Cannot revert ${this.name}: ${cardPayments[0].count} subscription payment(s) use method "card", which does not exist in the previous schema. Remove or migrate those rows before reverting.`,
      );
    }

    const incompatiblePayments = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count
       FROM "subscription_payments"
       WHERE "currency" NOT IN ('RWF', 'USD') OR "amount" > 2147483647`,
    )) as Array<{ count: number }>;
    if (Number(incompatiblePayments[0]?.count ?? 0) > 0) {
      throw new Error(
        `Cannot revert ${this.name}: ${incompatiblePayments[0].count} subscription payment(s) use currencies outside RWF/USD or amounts exceeding 32-bit integer range. Clean up or back up those rows before reverting.`,
      );
    }

    const incompatiblePlanPrices = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count
       FROM "plan_prices"
       WHERE "currency" NOT IN ('RWF', 'USD') OR "monthly_price" > 2147483647`,
    )) as Array<{ count: number }>;
    if (Number(incompatiblePlanPrices[0]?.count ?? 0) > 0) {
      throw new Error(
        `Cannot revert ${this.name}: ${incompatiblePlanPrices[0].count} plan_prices row(s) use currencies outside RWF/USD or prices exceeding 32-bit integer range and would be lost on rollback. Remove those rows before reverting.`,
      );
    }

    // 1. Restore monthly_price_rwf and monthly_price_usd columns on plans
    await queryRunner.query(`
      ALTER TABLE "plans"
        ADD COLUMN "monthly_price_rwf" integer,
        ADD COLUMN "monthly_price_usd" integer,
        ADD CONSTRAINT "CHK_plans_price_rwf_nonneg" CHECK ("monthly_price_rwf" IS NULL OR "monthly_price_rwf" >= 0),
        ADD CONSTRAINT "CHK_plans_price_usd_nonneg" CHECK ("monthly_price_usd" IS NULL OR "monthly_price_usd" >= 0)
    `);

    await queryRunner.query(`
      UPDATE "plans" p
      SET "monthly_price_usd" = pp."monthly_price"::integer
      FROM "plan_prices" pp
      WHERE pp."plan_code" = p."code" AND pp."currency" = 'USD'
    `);

    await queryRunner.query(`
      UPDATE "plans" p
      SET "monthly_price_rwf" = pp."monthly_price"::integer
      FROM "plan_prices" pp
      WHERE pp."plan_code" = p."code" AND pp."currency" = 'RWF'
    `);

    await queryRunner.query(
      `GRANT UPDATE ("monthly_price_rwf", "monthly_price_usd") ON TABLE "plans" TO bizflow_platform`,
    );

    // 2. Drop plan_prices
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "plan_prices" FROM PUBLIC, bizflow_app, bizflow_system, bizflow_platform`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "plan_prices"`);

    // 3. Revert subscription_payments amount and currency constraint
    await queryRunner.query(`
      ALTER TABLE "subscription_payments"
        ALTER COLUMN "amount" TYPE integer,
        DROP CONSTRAINT IF EXISTS "CHK_subscription_payments_currency",
        ADD CONSTRAINT "CHK_subscription_payments_currency" CHECK ("currency" IN ('RWF', 'USD'))
    `);

    // 4. Recreate subscription_payment_method_enum without 'card'
    await queryRunner.query(
      `ALTER TYPE "public"."subscription_payment_method_enum" RENAME TO "subscription_payment_method_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."subscription_payment_method_enum" AS ENUM('mobile_money', 'bank_transfer', 'cash', 'other')`,
    );
    await queryRunner.query(`
      ALTER TABLE "subscription_payments"
        ALTER COLUMN "method" TYPE "public"."subscription_payment_method_enum"
        USING "method"::text::"public"."subscription_payment_method_enum"
    `);
    await queryRunner.query(
      `DROP TYPE "public"."subscription_payment_method_enum_old"`,
    );
  }
}
