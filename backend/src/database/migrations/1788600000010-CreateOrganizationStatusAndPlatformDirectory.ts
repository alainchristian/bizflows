import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates `organization_status` (separate from `organizations` so the tenant
 * role can never mutate suspension status) and grants `bizflow_platform`
 * minimal column-level directory SELECT privileges on `organizations`,
 * `memberships`, and `users`.
 *
 * No row in `organization_status` means the organization is active.
 */
export class CreateOrganizationStatusAndPlatformDirectory1788600000010
  implements MigrationInterface
{
  name = 'CreateOrganizationStatusAndPlatformDirectory1788600000010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."organization_status_enum" AS ENUM('active', 'suspended')`,
    );

    await queryRunner.query(`
      CREATE TABLE "organization_status" (
        "organization_id" uuid NOT NULL,
        "status" "public"."organization_status_enum" NOT NULL DEFAULT 'active',
        "reason" text,
        "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "changed_by_platform_user_id" uuid,
        CONSTRAINT "PK_organization_status" PRIMARY KEY ("organization_id"),
        CONSTRAINT "FK_organization_status_organization" FOREIGN KEY ("organization_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_organization_status_platform_user" FOREIGN KEY ("changed_by_platform_user_id")
          REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `ALTER TABLE "organization_status" ENABLE ROW LEVEL SECURITY`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_status" FORCE ROW LEVEL SECURITY`,
    );

    await queryRunner.query(`
      CREATE POLICY "organization_status_tenant_read" ON "organization_status"
      FOR SELECT TO bizflow_app
      USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
    `);

    await queryRunner.query(`
      CREATE POLICY "organization_status_platform_all" ON "organization_status"
      FOR ALL TO bizflow_platform
      USING (true)
      WITH CHECK (true)
    `);

    // Default privileges grant bizflow_app and bizflow_system full access on
    // new tables. Revoke everything first, then grant only the two columns
    // needed for enforcement (never `reason`, never writes).
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "organization_status" FROM PUBLIC, bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `GRANT SELECT ("organization_id", "status") ON TABLE "organization_status" TO bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `GRANT SELECT, INSERT, UPDATE ON TABLE "organization_status" TO bizflow_platform`,
    );

    // Column-scoped directory access for bizflow_platform (no BYPASSRLS,
    // no access to password_hash or any business/financial table).
    await queryRunner.query(
      `GRANT SELECT ("id", "name", "country_code", "base_currency", "timezone", "industry", "created_at") ON TABLE "organizations" TO bizflow_platform`,
    );
    await queryRunner.query(
      `GRANT SELECT ("organization_id", "user_id", "role", "created_at") ON TABLE "memberships" TO bizflow_platform`,
    );
    await queryRunner.query(
      `GRANT SELECT ("id", "email", "full_name") ON TABLE "users" TO bizflow_platform`,
    );

    // Additive SELECT-only RLS policies for bizflow_platform on tables with RLS.
    // Existing tenant policies are untouched.
    await queryRunner.query(`
      CREATE POLICY "organizations_platform_read" ON "organizations"
      FOR SELECT TO bizflow_platform
      USING (true)
    `);
    await queryRunner.query(`
      CREATE POLICY "memberships_platform_read" ON "memberships"
      FOR SELECT TO bizflow_platform
      USING (true)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP POLICY IF EXISTS "memberships_platform_read" ON "memberships"`,
    );
    await queryRunner.query(
      `DROP POLICY IF EXISTS "organizations_platform_read" ON "organizations"`,
    );

    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "users" FROM bizflow_platform`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "memberships" FROM bizflow_platform`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "organizations" FROM bizflow_platform`,
    );

    await queryRunner.query(
      `DROP POLICY IF EXISTS "organization_status_platform_all" ON "organization_status"`,
    );
    await queryRunner.query(
      `DROP POLICY IF EXISTS "organization_status_tenant_read" ON "organization_status"`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "organization_status" FROM PUBLIC, bizflow_app, bizflow_system, bizflow_platform`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "organization_status"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."organization_status_enum"`);
  }
}
