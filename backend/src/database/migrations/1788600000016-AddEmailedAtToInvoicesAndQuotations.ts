import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `emailed_at` (TIMESTAMPTZ, nullable) to `invoices` and `quotations` so
 * issuing a document (`sent_at`) is tracked separately from emailing it
 * (`emailed_at`).
 *
 * Backfills existing sent documents with `emailed_at = sent_at` across every
 * organization. Because `invoices`, `quotations`, and `organizations` have
 * `FORCE ROW LEVEL SECURITY`, the backfill loops over every organization id
 * discovered from `organization_status` (no RLS) and `users`/`memberships`
 * setting `app.current_org_id` per org, followed by a plain fallback UPDATE
 * for superuser-visible rows. RLS is never disabled.
 */
export class AddEmailedAtToInvoicesAndQuotations1788600000016
  implements MigrationInterface
{
  name = 'AddEmailedAtToInvoicesAndQuotations1788600000016';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoices" ADD COLUMN "emailed_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotations" ADD COLUMN "emailed_at" TIMESTAMP WITH TIME ZONE`,
    );

    await queryRunner.query(`
      DO $$
      DECLARE
        org_rec RECORD;
        user_rec RECORD;
        mem_rec RECORD;
      BEGIN
        -- 1. Cover every organization tracked in organization_status (no RLS).
        FOR org_rec IN SELECT "organization_id" FROM "organization_status" LOOP
          PERFORM set_config('app.current_org_id', org_rec."organization_id"::text, true);

          UPDATE "invoices"
             SET "emailed_at" = "sent_at"
           WHERE "organization_id" = org_rec."organization_id"
             AND "sent_at" IS NOT NULL
             AND "emailed_at" IS NULL;

          UPDATE "quotations"
             SET "emailed_at" = "sent_at"
           WHERE "organization_id" = org_rec."organization_id"
             AND "sent_at" IS NOT NULL
             AND "emailed_at" IS NULL;
        END LOOP;

        -- 2. Also cover any organization reachable via users -> memberships (users has no RLS).
        FOR user_rec IN SELECT "id" FROM "users" LOOP
          PERFORM set_config('app.current_user_id', user_rec."id"::text, true);
          FOR mem_rec IN
            SELECT DISTINCT "organization_id" FROM "memberships" WHERE "user_id" = user_rec."id"
          LOOP
            PERFORM set_config('app.current_org_id', mem_rec."organization_id"::text, true);

            UPDATE "invoices"
               SET "emailed_at" = "sent_at"
             WHERE "organization_id" = mem_rec."organization_id"
               AND "sent_at" IS NOT NULL
               AND "emailed_at" IS NULL;

            UPDATE "quotations"
               SET "emailed_at" = "sent_at"
             WHERE "organization_id" = mem_rec."organization_id"
               AND "sent_at" IS NOT NULL
               AND "emailed_at" IS NULL;
          END LOOP;
        END LOOP;

        PERFORM set_config('app.current_org_id', '', true);
        PERFORM set_config('app.current_user_id', '', true);
      END $$;
    `);

    // 3. Fallback for superuser-visible rows whose org was not in organization_status or memberships.
    await queryRunner.query(`
      UPDATE "invoices"
         SET "emailed_at" = "sent_at"
       WHERE "sent_at" IS NOT NULL
         AND "emailed_at" IS NULL
    `);
    await queryRunner.query(`
      UPDATE "quotations"
         SET "emailed_at" = "sent_at"
       WHERE "sent_at" IS NOT NULL
         AND "emailed_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "quotations" DROP COLUMN "emailed_at"`);
    await queryRunner.query(`ALTER TABLE "invoices" DROP COLUMN "emailed_at"`);
  }
}
