import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Permanently records every user who has ever held the `owner` role on any
 * organization, so demoting a user from owner cannot grant them a second
 * 30-day free trial when they create another business.
 *
 * Zero privileges on `user_owner_history` for `bizflow_app`, `bizflow_system`,
 * `bizflow_platform`, and `PUBLIC`. All SECURITY DEFINER trigger functions pin
 * `search_path` and revoke EXECUTE from PUBLIC.
 */
export class TrackOwnerTrialHistory1788600000012 implements MigrationInterface {
  name = 'TrackOwnerTrialHistory1788600000012';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_owner_history" (
        "user_id" uuid NOT NULL,
        "first_owned_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_owner_history" PRIMARY KEY ("user_id"),
        CONSTRAINT "FK_user_owner_history_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "user_owner_history" FROM PUBLIC, bizflow_app, bizflow_system, bizflow_platform`,
    );

    // Backfill from all current owners.
    await queryRunner.query(`
      INSERT INTO "user_owner_history" ("user_id")
      SELECT DISTINCT "user_id"
      FROM "memberships"
      WHERE "role" = 'owner'
      ON CONFLICT ("user_id") DO NOTHING
    `);

    await queryRunner.query(`
      CREATE FUNCTION "public"."record_user_owner_history"()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $$
      BEGIN
        IF NEW.role = 'owner' THEN
          INSERT INTO public.user_owner_history (user_id)
          VALUES (NEW.user_id)
          ON CONFLICT (user_id) DO NOTHING;
        END IF;
        RETURN NEW;
      END;
      $$;
    `);
    await queryRunner.query(
      `REVOKE ALL ON FUNCTION "public"."record_user_owner_history"() FROM PUBLIC`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "memberships_record_owner_history"
      AFTER INSERT OR UPDATE OF "role" ON "memberships"
      FOR EACH ROW EXECUTE FUNCTION "public"."record_user_owner_history"();
    `);

    // Update subscription trigger to check permanent user_owner_history instead of current memberships.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "public"."create_organization_subscription"()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $$
      DECLARE
        v_user_id uuid;
        v_ever_owned boolean := false;
      BEGIN
        v_user_id := NULLIF(current_setting('app.current_user_id', true), '')::uuid;

        IF v_user_id IS NOT NULL THEN
          PERFORM pg_advisory_xact_lock(hashtext('user_trial:' || v_user_id::text));
          SELECT EXISTS (
            SELECT 1 FROM public.user_owner_history
            WHERE user_id = v_user_id
          ) INTO v_ever_owned;
        END IF;

        IF v_ever_owned THEN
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Restore previous create_organization_subscription checking current memberships.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "public"."create_organization_subscription"()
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

    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "memberships_record_owner_history" ON "memberships"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS "public"."record_user_owner_history"()`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "user_owner_history"`);
  }
}
