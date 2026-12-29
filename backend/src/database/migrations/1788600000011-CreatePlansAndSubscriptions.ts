import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Introduces BizFlow SaaS billing tables (`plans`, `subscriptions`,
 * `subscription_payments`), strictly separate from tenant `payments`.
 *
 * Security model:
 * - `bizflow_app` & `bizflow_system`: SELECT only on `plans` and on the
 *   current organization's `subscriptions` row (RLS enforced & forced).
 *   Zero access to `subscription_payments`. No direct write to `subscriptions`.
 * - New organizations receive a `subscriptions` row via an AFTER INSERT
 *   trigger: 30-day trial only for the first business a user ever owns;
 *   subsequent businesses start expired.
 * - Choosing Free is permitted only via `public.choose_free_plan()`
 *   (SECURITY DEFINER, pinned search_path, EXECUTE revoked from PUBLIC),
 *   which operates solely on `app.current_org_id` when expired and not suspended.
 * - `bizflow_platform`: column-scoped UPDATE on `plans` and `subscriptions`,
 *   and append-only SELECT/INSERT on `subscription_payments`.
 */
export class CreatePlansAndSubscriptions1788600000011 implements MigrationInterface {
  name = 'CreatePlansAndSubscriptions1788600000011';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."plan_code_enum" AS ENUM('free', 'starter', 'business')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."subscription_payment_method_enum" AS ENUM('mobile_money', 'bank_transfer', 'cash', 'other')`,
    );

    // 1. plans
    await queryRunner.query(`
      CREATE TABLE "plans" (
        "code" "public"."plan_code_enum" NOT NULL,
        "name" character varying(100) NOT NULL,
        "monthly_price_rwf" integer,
        "monthly_price_usd" integer,
        "max_users" integer,
        "max_invoices_per_month" integer,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_plans" PRIMARY KEY ("code"),
        CONSTRAINT "CHK_plans_price_rwf_nonneg" CHECK ("monthly_price_rwf" IS NULL OR "monthly_price_rwf" >= 0),
        CONSTRAINT "CHK_plans_price_usd_nonneg" CHECK ("monthly_price_usd" IS NULL OR "monthly_price_usd" >= 0),
        CONSTRAINT "CHK_plans_max_users_pos" CHECK ("max_users" IS NULL OR "max_users" >= 1),
        CONSTRAINT "CHK_plans_max_invoices_pos" CHECK ("max_invoices_per_month" IS NULL OR "max_invoices_per_month" >= 1)
      )
    `);

    // Seed the three launch plans; prices are NULL (not set) until configured by platform owner.
    await queryRunner.query(`
      INSERT INTO "plans" ("code", "name", "monthly_price_rwf", "monthly_price_usd", "max_users", "max_invoices_per_month")
      VALUES
        ('free', 'Free', NULL, NULL, 1, 10),
        ('starter', 'Starter', NULL, NULL, 3, NULL),
        ('business', 'Business', NULL, NULL, 10, NULL)
    `);

    // 2. subscriptions
    await queryRunner.query(`
      CREATE TABLE "subscriptions" (
        "organization_id" uuid NOT NULL,
        "plan_code" "public"."plan_code_enum" NOT NULL DEFAULT 'free',
        "trial_ends_at" TIMESTAMP WITH TIME ZONE,
        "paid_until" TIMESTAMP WITH TIME ZONE,
        "free_chosen_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_subscriptions" PRIMARY KEY ("organization_id"),
        CONSTRAINT "FK_subscriptions_organization" FOREIGN KEY ("organization_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_subscriptions_plan" FOREIGN KEY ("plan_code")
          REFERENCES "plans"("code") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY`);

    await queryRunner.query(`
      CREATE POLICY "subscriptions_tenant_read" ON "subscriptions"
      FOR SELECT TO bizflow_app
      USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
    `);

    await queryRunner.query(`
      CREATE POLICY "subscriptions_platform_all" ON "subscriptions"
      FOR ALL TO bizflow_platform
      USING (true)
      WITH CHECK (true)
    `);

    // Backfill existing organizations with a 30-day trial starting now.
    await queryRunner.query(`
      INSERT INTO "subscriptions" ("organization_id", "plan_code", "trial_ends_at")
      SELECT "id", 'free', now() + interval '30 days'
      FROM "organizations"
      ON CONFLICT ("organization_id") DO NOTHING
    `);

    // 3. subscription_payments (append-only)
    await queryRunner.query(`
      CREATE TABLE "subscription_payments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "organization_id" uuid NOT NULL,
        "plan_code" "public"."plan_code_enum" NOT NULL,
        "currency" character(3) NOT NULL,
        "amount" integer NOT NULL,
        "months" integer NOT NULL,
        "method" "public"."subscription_payment_method_enum" NOT NULL,
        "reference" character varying(200) NOT NULL,
        "period_start" TIMESTAMP WITH TIME ZONE NOT NULL,
        "period_end" TIMESTAMP WITH TIME ZONE NOT NULL,
        "recorded_by_platform_user_id" uuid NOT NULL,
        "recorded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_subscription_payments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_subscription_payments_org" FOREIGN KEY ("organization_id")
          REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_subscription_payments_plan" FOREIGN KEY ("plan_code")
          REFERENCES "plans"("code") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_subscription_payments_platform_user" FOREIGN KEY ("recorded_by_platform_user_id")
          REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "CHK_subscription_payments_paid_plan" CHECK ("plan_code" IN ('starter', 'business')),
        CONSTRAINT "CHK_subscription_payments_currency" CHECK ("currency" IN ('RWF', 'USD')),
        CONSTRAINT "CHK_subscription_payments_amount_pos" CHECK ("amount" > 0),
        CONSTRAINT "CHK_subscription_payments_months_range" CHECK ("months" >= 1 AND "months" <= 24)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_subscription_payments_org_reference"
      ON "subscription_payments" ("organization_id", lower(trim("reference")))
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_subscription_payments_org_recorded_at"
      ON "subscription_payments" ("organization_id", "recorded_at" DESC)
    `);

    await queryRunner.query(`
      CREATE FUNCTION "public"."reject_subscription_payment_mutation"() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'subscription_payments is append-only: % is not permitted', TG_OP;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await queryRunner.query(`
      CREATE TRIGGER "subscription_payments_append_only"
      BEFORE UPDATE OR DELETE ON "subscription_payments"
      FOR EACH ROW EXECUTE FUNCTION "public"."reject_subscription_payment_mutation"();
    `);

    // 4. Trigger: create subscriptions row on organization insert.
    // Trial (30 days) goes only to the first business a user ever owns;
    // subsequent businesses start expired (trial_ends_at = NULL).
    await queryRunner.query(`
      CREATE FUNCTION "public"."create_organization_subscription"()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $$
      DECLARE
        v_user_id uuid;
        v_already_owns boolean := false;
      BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::uuid;

        IF v_user_id IS NOT NULL THEN
          PERFORM pg_advisory_xact_lock(hashtext('user_trial:' || v_user_id::text));
          SELECT EXISTS (
            SELECT 1 FROM public.memberships
            WHERE user_id = v_user_id AND role = 'owner'
          ) INTO v_already_owns;
        END IF;

        IF v_already_owns THEN
          INSERT INTO public.subscriptions (organization_id, plan_code, trial_ends_at)
          VALUES (NEW.id, 'free', NULL);
        ELSE
          INSERT INTO public.subscriptions (organization_id, plan_code, trial_ends_at)
          VALUES (NEW.id, 'free', now() + interval '30 days');
        END IF;

        RETURN NEW;
      END;
      $$;
    `);
    await queryRunner.query(
      `REVOKE ALL ON FUNCTION "public"."create_organization_subscription"() FROM PUBLIC`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "organizations_create_subscription"
      AFTER INSERT ON "organizations"
      FOR EACH ROW EXECUTE FUNCTION "public"."create_organization_subscription"();
    `);

    // 5. SECURITY DEFINER function for choosing Free plan when expired.
    await queryRunner.query(`
      CREATE FUNCTION "public"."choose_free_plan"()
      RETURNS void
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $$
      DECLARE
        v_org_id uuid;
        v_sub public.subscriptions%ROWTYPE;
        v_suspended boolean := false;
      BEGIN
        v_org_id := NULLIF(current_setting('app.current_org_id', true), '')::uuid;
        IF v_org_id IS NULL THEN
          RAISE EXCEPTION 'NO_ORGANIZATION_CONTEXT';
        END IF;

        SELECT EXISTS (
          SELECT 1 FROM public.organization_status
          WHERE organization_id = v_org_id AND status = 'suspended'
        ) INTO v_suspended;
        IF v_suspended THEN
          RAISE EXCEPTION 'ORGANIZATION_SUSPENDED';
        END IF;

        SELECT * INTO v_sub
        FROM public.subscriptions
        WHERE organization_id = v_org_id
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'SUBSCRIPTION_NOT_FOUND';
        END IF;

        -- Only allowed when expired: not trialing, not active (including 7-day grace), and Free not already chosen.
        IF (v_sub.trial_ends_at IS NOT NULL AND now() < v_sub.trial_ends_at)
           OR (v_sub.paid_until IS NOT NULL AND now() <= v_sub.paid_until + interval '7 days')
           OR (v_sub.free_chosen_at IS NOT NULL)
        THEN
          RAISE EXCEPTION 'SUBSCRIPTION_NOT_EXPIRED';
        END IF;

        UPDATE public.subscriptions
        SET plan_code = 'free',
            free_chosen_at = now(),
            updated_at = now()
        WHERE organization_id = v_org_id;
      END;
      $$;
    `);
    await queryRunner.query(
      `REVOKE ALL ON FUNCTION "public"."choose_free_plan"() FROM PUBLIC`,
    );
    await queryRunner.query(
      `GRANT EXECUTE ON FUNCTION "public"."choose_free_plan"() TO bizflow_app`,
    );

    // 6. SECURITY DEFINER helper to check if the current user owns any suspended organization
    // (used during POST /organizations before an org context exists, without widening RLS).
    await queryRunner.query(`
      CREATE FUNCTION "public"."user_owns_suspended_organization"()
      RETURNS boolean
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $$
      DECLARE
        v_user_id uuid;
      BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::uuid;
        IF v_user_id IS NULL THEN
          RETURN false;
        END IF;

        RETURN EXISTS (
          SELECT 1
          FROM public.memberships m
          INNER JOIN public.organization_status os ON os.organization_id = m.organization_id
          WHERE m.user_id = v_user_id
            AND m.role = 'owner'
            AND os.status = 'suspended'
        );
      END;
      $$;
    `);
    await queryRunner.query(
      `REVOKE ALL ON FUNCTION "public"."user_owns_suspended_organization"() FROM PUBLIC`,
    );
    await queryRunner.query(
      `GRANT EXECUTE ON FUNCTION "public"."user_owns_suspended_organization"() TO bizflow_app`,
    );

    // 7. Least-privilege grants
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "plans" FROM PUBLIC, bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "subscriptions" FROM PUBLIC, bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "subscription_payments" FROM PUBLIC, bizflow_app, bizflow_system`,
    );

    // Tenant & system roles: read-only on plans and subscriptions; zero access to subscription_payments
    await queryRunner.query(
      `GRANT SELECT ON TABLE "plans" TO bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `GRANT SELECT ON TABLE "subscriptions" TO bizflow_app, bizflow_system`,
    );

    // Platform role: column-scoped updates on plans & subscriptions, append-only on subscription_payments
    await queryRunner.query(
      `GRANT SELECT, UPDATE ("name", "monthly_price_rwf", "monthly_price_usd", "max_users", "max_invoices_per_month", "updated_at") ON TABLE "plans" TO bizflow_platform`,
    );
    await queryRunner.query(
      `GRANT SELECT, UPDATE ("plan_code", "paid_until", "free_chosen_at", "updated_at") ON TABLE "subscriptions" TO bizflow_platform`,
    );
    await queryRunner.query(
      `GRANT SELECT, INSERT ON TABLE "subscription_payments" TO bizflow_platform`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "subscription_payments" FROM PUBLIC, bizflow_app, bizflow_system, bizflow_platform`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "subscriptions" FROM PUBLIC, bizflow_app, bizflow_system, bizflow_platform`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "plans" FROM PUBLIC, bizflow_app, bizflow_system, bizflow_platform`,
    );

    await queryRunner.query(
      `DROP FUNCTION IF EXISTS "public"."user_owns_suspended_organization"()`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS "public"."choose_free_plan"()`);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "organizations_create_subscription" ON "organizations"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS "public"."create_organization_subscription"()`,
    );

    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "subscription_payments_append_only" ON "subscription_payments"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS "public"."reject_subscription_payment_mutation"()`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_subscription_payments_org_recorded_at"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_subscription_payments_org_reference"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "subscription_payments"`);

    await queryRunner.query(
      `DROP POLICY IF EXISTS "subscriptions_platform_all" ON "subscriptions"`,
    );
    await queryRunner.query(
      `DROP POLICY IF EXISTS "subscriptions_tenant_read" ON "subscriptions"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "subscriptions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "plans"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."subscription_payment_method_enum"`,
    );
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."plan_code_enum"`);
  }
}
