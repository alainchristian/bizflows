import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per CLAUDE.md rule 6 / blueprint Section 31-32: financial mutations
 * (invoice status changes, credit notes -- the two that exist as of Step
 * 9) write an append-only audit trail. "Append-only" is enforced at the
 * database layer, not just by omitting update/delete methods from the
 * application code (the same defense-in-depth philosophy as RLS backing
 * up tenant scoping): a trigger rejects any UPDATE or DELETE outright,
 * so even a bug (or a future developer reaching for `.save()` on an
 * existing row) cannot silently rewrite history.
 */
export class CreateAuditLogs1788600000001 implements MigrationInterface {
  name = 'CreateAuditLogs1788600000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "organization_id" uuid NOT NULL, "actor_user_id" uuid, "action" character varying NOT NULL, "entity_type" character varying NOT NULL, "entity_id" uuid NOT NULL, "old_value" jsonb, "new_value" jsonb, "ip_address" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_audit_logs" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_audit_logs_organization" ON "audit_logs" ("organization_id")`);
    await queryRunner.query(`CREATE INDEX "IDX_audit_logs_entity" ON "audit_logs" ("entity_type", "entity_id")`);

    // No FK on organization_id/actor_user_id to organizations/users: this
    // table is written by bizflow_system (background jobs, no per-request
    // org context to validate against at insert time in the same way
    // TenantScopedRepository does) as well as by request-handling code,
    // and actor_user_id is nullable for system-initiated entries -- see
    // docs/architecture/scheduled-jobs.md.

    await queryRunner.query(`ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "audit_logs_isolation" ON "audit_logs"
      USING ("organization_id"::text = current_setting('app.current_org_id', true))
    `);

    await queryRunner.query(`
      CREATE FUNCTION reject_audit_log_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs is append-only: % is not permitted', TG_OP;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await queryRunner.query(`
      CREATE TRIGGER audit_logs_append_only
      BEFORE UPDATE OR DELETE ON "audit_logs"
      FOR EACH ROW EXECUTE FUNCTION reject_audit_log_mutation();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER "audit_logs_append_only" ON "audit_logs"`);
    await queryRunner.query(`DROP FUNCTION reject_audit_log_mutation()`);
    await queryRunner.query(`DROP POLICY "audit_logs_isolation" ON "audit_logs"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_audit_logs_entity"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_audit_logs_organization"`);
    await queryRunner.query(`DROP TABLE "audit_logs"`);
  }
}
