import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';

export interface RolePasswordEnv {
  MIGRATION_DATABASE_URL?: string;
  DATABASE_URL?: string;
  SYSTEM_DATABASE_URL?: string;
  PLATFORM_DATABASE_URL?: string;
}

const TARGET_ROLES = [
  { role: 'bizflow_app', envVar: 'DATABASE_URL' },
  { role: 'bizflow_system', envVar: 'SYSTEM_DATABASE_URL' },
  { role: 'bizflow_platform', envVar: 'PLATFORM_DATABASE_URL' },
] as const;

function extractPasswordFromUrl(rawUrl: string | undefined, envVar: string): string {
  if (!rawUrl || rawUrl.trim().length === 0) {
    throw new Error(`${envVar} must be set.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`${envVar} is not a valid URL.`);
  }
  if (!parsed.password) {
    throw new Error(`${envVar} must include a non-empty password.`);
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.password);
  } catch {
    throw new Error(`${envVar} contains an invalid percent-encoded password.`);
  }
  if (decoded.length === 0) {
    throw new Error(`${envVar} must include a non-empty password.`);
  }
  return decoded;
}

export async function setRolePasswords(env: RolePasswordEnv): Promise<string[]> {
  const migrationUrl = env.MIGRATION_DATABASE_URL?.trim();
  if (!migrationUrl) {
    throw new Error('MIGRATION_DATABASE_URL must be set.');
  }

  const updates = TARGET_ROLES.map(({ role, envVar }) => ({
    role,
    password: extractPasswordFromUrl(env[envVar], envVar),
  }));

  const dataSource = new DataSource({
    type: 'postgres',
    url: migrationUrl,
    logging: false,
  });
  await dataSource.initialize();

  try {
    await dataSource.transaction(async (manager) => {
      for (const { role, password } of updates) {
        // Pass the password only via a transaction-local bind parameter so it
        // never appears in any SQL text, and let PostgreSQL's format(%I, %L)
        // handle quotes, $, backslashes, and all other special characters safely.
        await manager.query(`SELECT set_config('bizflow.tmp_role_password', $1, true)`, [password]);
        await manager.query(`
          DO $$
          BEGIN
            EXECUTE format(
              'ALTER ROLE %I WITH PASSWORD %L',
              '${role}',
              current_setting('bizflow.tmp_role_password')
            );
          END
          $$;
        `);
        await manager.query(`SELECT set_config('bizflow.tmp_role_password', '', true)`);
      }
    });
    return updates.map((u) => u.role);
  } catch (err) {
    // Re-throw a sanitized error that can never leak a password or SQL text.
    const driverErr =
      typeof err === 'object' && err !== null && 'driverError' in err
        ? (err as { driverError?: { code?: unknown } }).driverError
        : undefined;
    const pgCode = driverErr?.code ? String(driverErr.code) : undefined;
    throw new Error(
      pgCode
        ? `Failed to update database role passwords (PostgreSQL error code ${pgCode}).`
        : 'Failed to update database role passwords.',
    );
  } finally {
    await dataSource.destroy();
  }
}

async function main(): Promise<void> {
  loadEnv({ path: '.env.local' });
  loadEnv({ path: '.env' });

  const updated = await setRolePasswords(process.env);
  process.stdout.write(`Updated passwords for roles: ${updated.join(', ')}.\n`);
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : 'Unknown error';
    process.stderr.write(`Error: ${message}\n`);
    process.exit(1);
  });
}
