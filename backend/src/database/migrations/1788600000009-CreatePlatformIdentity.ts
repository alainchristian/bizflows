import { MigrationInterface, QueryRunner } from 'typeorm';

function extractPlatformRolePassword(): string {
  const url = process.env.PLATFORM_DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      'PLATFORM_DATABASE_URL must be set in the environment before running the CreatePlatformIdentity migration (the bizflow_platform role password is read from it, never hard-coded).',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('PLATFORM_DATABASE_URL is not a valid URL.');
  }
  const password = decodeURIComponent(parsed.password ?? '');
  if (!password) {
    throw new Error(
      'PLATFORM_DATABASE_URL must include a password for the bizflow_platform role.',
    );
  }
  return password;
}

/**
 * Creates the platform-administration identity tables (`platform_users`,
 * `platform_audit_logs`) and the dedicated least-privilege PostgreSQL role
 * `bizflow_platform`.
 *
 * Security boundaries enforced at the database layer:
 * - `bizflow_platform` is NOSUPERUSER NOBYPASSRLS and receives ONLY:
 *   USAGE on schema public, SELECT + UPDATE(last_login_at) on platform_users,
 *   and SELECT + INSERT on platform_audit_logs. Zero access to any tenant table.
 * - Default privileges previously granted `bizflow_app` and `bizflow_system`
 *   CRUD on all new tables; this migration explicitly REVOKES all privileges
 *   from PUBLIC, `bizflow_app`, and `bizflow_system` on both platform tables.
 * - `platform_audit_logs` is append-only, enforced by a BEFORE UPDATE OR DELETE
 *   trigger matching `audit_logs`.
 */
export class CreatePlatformIdentity1788600000009 implements MigrationInterface {
  name = 'CreatePlatformIdentity1788600000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rawPassword = extractPlatformRolePassword();
    const escapedPassword = rawPassword.replace(/'/g, "''");

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bizflow_platform') THEN
          CREATE ROLE bizflow_platform LOGIN PASSWORD '${escapedPassword}'
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        ELSE
          ALTER ROLE bizflow_platform WITH LOGIN PASSWORD '${escapedPassword}'
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        END IF;
      END
      $$;
    `);

    await queryRunner.query(
      `CREATE TYPE "public"."platform_users_role_enum" AS ENUM('owner')`,
    );

    await queryRunner.query(`
      CREATE TABLE "platform_users" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "email" character varying NOT NULL,
        "password_hash" character varying NOT NULL,
        "full_name" character varying NOT NULL,
        "role" "public"."platform_users_role_enum" NOT NULL DEFAULT 'owner',
        "is_active" boolean NOT NULL DEFAULT true,
        "token_version" integer NOT NULL DEFAULT 1,
        "last_login_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_platform_users" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_platform_users_email" UNIQUE ("email")
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_platform_users_email_lower"
      ON "platform_users" (lower(trim("email")))
    `);

    await queryRunner.query(`
      CREATE TABLE "platform_audit_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "actor_platform_user_id" uuid,
        "action" character varying NOT NULL,
        "entity_type" character varying NOT NULL,
        "entity_id" character varying,
        "metadata" jsonb,
        "ip" character varying,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_platform_audit_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_platform_audit_logs_actor" FOREIGN KEY ("actor_platform_user_id")
          REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_platform_audit_logs_created_at" ON "platform_audit_logs" ("created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_platform_audit_logs_actor" ON "platform_audit_logs" ("actor_platform_user_id")`,
    );

    // Append-only trigger on platform_audit_logs
    await queryRunner.query(`
      CREATE FUNCTION reject_platform_audit_log_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'platform_audit_logs is append-only: % is not permitted', TG_OP;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      CREATE TRIGGER platform_audit_logs_append_only
      BEFORE UPDATE OR DELETE ON "platform_audit_logs"
      FOR EACH ROW EXECUTE FUNCTION reject_platform_audit_log_mutation();
    `);

    // Revoke default privileges inherited by bizflow_app and bizflow_system
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "platform_users" FROM PUBLIC, bizflow_app, bizflow_system`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "platform_audit_logs" FROM PUBLIC, bizflow_app, bizflow_system`,
    );

    // Least-privilege grants for bizflow_platform
    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO bizflow_platform`);
    await queryRunner.query(
      `GRANT SELECT, UPDATE ("last_login_at") ON TABLE "platform_users" TO bizflow_platform`,
    );
    await queryRunner.query(
      `GRANT SELECT, INSERT ON TABLE "platform_audit_logs" TO bizflow_platform`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "platform_audit_logs_append_only" ON "platform_audit_logs"`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS reject_platform_audit_log_mutation()`);

    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "platform_audit_logs" FROM bizflow_platform`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "platform_users" FROM bizflow_platform`,
    );
    await queryRunner.query(`REVOKE USAGE ON SCHEMA public FROM bizflow_platform`);

    await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_platform_audit_logs_actor"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_platform_audit_logs_created_at"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "platform_audit_logs"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "public"."UQ_platform_users_email_lower"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "platform_users"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."platform_users_role_enum"`);

    // Drop the role if no other database in this PostgreSQL cluster depends on it
    // (e.g. a single-DB CI instance drops it cleanly, while a multi-DB local setup
    // with bizflow + bizflow_test does not fail down()).
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'bizflow_platform') THEN
          DROP ROLE bizflow_platform;
        END IF;
      EXCEPTION
        WHEN dependent_objects_still_exist THEN
          NULL;
      END
      $$;
    `);
  }
}
