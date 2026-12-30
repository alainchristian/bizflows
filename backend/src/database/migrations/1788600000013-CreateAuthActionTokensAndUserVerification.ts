import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds single-use auth action tokens (`password_reset`, `email_verification`),
 * `users.token_version` (to invalidate old refresh tokens on password reset),
 * and `users.email_verified_at` (marking all existing accounts as verified).
 *
 * `bizflow_platform` receives zero privileges on `auth_action_tokens`.
 */
export class CreateAuthActionTokensAndUserVerification1788600000013 implements MigrationInterface {
  name = 'CreateAuthActionTokensAndUserVerification1788600000013';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN "token_version" integer NOT NULL DEFAULT 0,
      ADD COLUMN "email_verified_at" TIMESTAMP WITH TIME ZONE NULL
    `);

    // Mark all existing accounts as verified so deployment never locks out existing users.
    await queryRunner.query(`
      UPDATE "users"
      SET "email_verified_at" = now()
      WHERE "email_verified_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE "auth_action_tokens" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "purpose" character varying(32) NOT NULL,
        "token_hash" character varying(64) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "used_at" TIMESTAMP WITH TIME ZONE NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_auth_action_tokens" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_auth_action_tokens_hash" UNIQUE ("token_hash"),
        CONSTRAINT "CHK_auth_action_tokens_purpose" CHECK ("purpose" IN ('password_reset', 'email_verification')),
        CONSTRAINT "FK_auth_action_tokens_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_auth_action_tokens_user_purpose_unused"
      ON "auth_action_tokens" ("user_id", "purpose")
      WHERE "used_at" IS NULL
    `);

    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON TABLE "auth_action_tokens" FROM PUBLIC, bizflow_platform`,
    );
    await queryRunner.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_action_tokens" TO bizflow_app`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_auth_action_tokens_user_purpose_unused"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_action_tokens"`);
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "email_verified_at",
      DROP COLUMN IF EXISTS "token_version"
    `);
  }
}
