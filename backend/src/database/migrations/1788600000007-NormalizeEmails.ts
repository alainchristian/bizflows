import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Normalizes existing email addresses in `users` and `invitations` to
 * trimmed lowercase and adds a case-insensitive unique index on `users`.
 *
 * If any two user accounts would collide after trimming and lowercasing,
 * the migration aborts with an explicit error listing the colliding emails
 * so an operator can resolve them manually before re-running.
 */
export class NormalizeEmails1788600000007 implements MigrationInterface {
  name = 'NormalizeEmails1788600000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const collisions = (await queryRunner.query(`
      SELECT lower(trim("email")) AS normalized_email,
             array_agg("email" ORDER BY "created_at" ASC) AS emails
      FROM "users"
      GROUP BY lower(trim("email"))
      HAVING count(*) > 1
    `)) as Array<{ normalized_email: string; emails: string[] }>;

    if (collisions.length > 0) {
      const summary = collisions
        .map((row) => `${row.normalized_email}: [${row.emails.join(', ')}]`)
        .join('; ');
      throw new Error(
        `Cannot normalize user emails because multiple accounts would collide: ${summary}`,
      );
    }

    await queryRunner.query(`
      UPDATE "users"
      SET "email" = lower(trim("email"))
      WHERE "email" <> lower(trim("email"))
    `);

    await queryRunner.query(`
      UPDATE "invitations"
      SET "email" = lower(trim("email"))
      WHERE "email" <> lower(trim("email"))
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_users_email_lower" ON "users" (lower(trim("email")))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_users_email_lower"`);
  }
}
