import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A third Postgres role, alongside `bizflow` (migration superuser) and
 * `bizflow_app` (the running API's RLS-restricted role). Unlike either of
 * those, `bizflow_system` is `BYPASSRLS`: it exists ONLY for
 * scheduled/background-job code (Step 9's overdue-invoice check, and every
 * future job -- recurring invoices, subscription checks) that must operate
 * across every organization at once. A scheduled job has no HTTP request,
 * so there is no `app.current_org_id`/`app.current_user_id` for RLS to key
 * off of -- every tenant table's policy would hide every row from a
 * connection with those unset, including `organizations` itself. See
 * docs/architecture/scheduled-jobs.md for the full design and the rule
 * this role comes with: it must never be injected into request-handling
 * code, only into job classes, so this bypass has exactly one, narrow,
 * auditable way to be reached.
 *
 * Table/sequence grants mirror `bizflow_app`'s exactly (see
 * CreateAppRole) -- the only difference is BYPASSRLS.
 */
export class CreateSystemRole1788600000000 implements MigrationInterface {
  name = 'CreateSystemRole1788600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bizflow_system') THEN
          CREATE ROLE bizflow_system LOGIN PASSWORD 'bizflow_system_dev_password'
            NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
        END IF;
      END
      $$;
    `);

    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO bizflow_system`);
    await queryRunner.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bizflow_system`,
    );
    await queryRunner.query(
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO bizflow_system`,
    );
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bizflow_system
    `);
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO bizflow_system
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM bizflow_system
    `);
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        REVOKE USAGE, SELECT ON SEQUENCES FROM bizflow_system
    `);
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM bizflow_system`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM bizflow_system`,
    );
    await queryRunner.query(`REVOKE USAGE ON SCHEMA public FROM bizflow_system`);
    await queryRunner.query(`DROP ROLE IF EXISTS bizflow_system`);
  }
}
