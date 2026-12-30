import { config as loadEnv } from 'dotenv';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { DataSource } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { setRolePasswords } from '../src/database/scripts/set-role-passwords.js';

loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });

const execFileAsync = promisify(execFile);

function withPassword(rawUrl: string, newPassword: string): string {
  const parsed = new URL(rawUrl);
  parsed.password = encodeURIComponent(newPassword);
  return parsed.toString();
}

async function canLogin(url: string): Promise<boolean> {
  const ds = new DataSource({
    type: 'postgres',
    url,
    logging: false,
    extra: { max: 1, connectionTimeoutMillis: 3000 },
  });
  try {
    await ds.initialize();
    await ds.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    if (ds.isInitialized) {
      await ds.destroy().catch(() => undefined);
    }
  }
}

describe('db:set-role-passwords (e2e)', () => {
  it('sets role passwords safely with quotes and $, refuses old password, is idempotent, never prints passwords, and restores originals', async () => {
    const migrationUrl = process.env.MIGRATION_DATABASE_URL;
    const origAppUrl = process.env.DATABASE_URL;
    const origSystemUrl = process.env.SYSTEM_DATABASE_URL;
    const origPlatformUrl = process.env.PLATFORM_DATABASE_URL;

    expect(migrationUrl).toBeTruthy();
    expect(origAppUrl).toBeTruthy();
    expect(origSystemUrl).toBeTruthy();
    expect(origPlatformUrl).toBeTruthy();

    // Password containing single quote, double quote, and dollar sign (including $$)
    const specialAppPw = `App'Pw"With$And$$!1`;
    const specialSystemPw = `Sys'Pw"With$And$$!2`;
    const specialPlatformPw = `Plat'Pw"With$And$$!3`;

    const newAppUrl = withPassword(origAppUrl!, specialAppPw);
    const newSystemUrl = withPassword(origSystemUrl!, specialSystemPw);
    const newPlatformUrl = withPassword(origPlatformUrl!, specialPlatformPw);

    try {
      // Run the script CLI directly to verify stdout/stderr never print any password or SQL
      const tsxCli = resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
      const scriptPath = resolve(process.cwd(), 'src/database/scripts/set-role-passwords.ts');
      const { stdout, stderr } = await execFileAsync(process.execPath, [tsxCli, scriptPath], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: migrationUrl!,
          DATABASE_URL: newAppUrl,
          SYSTEM_DATABASE_URL: newSystemUrl,
          PLATFORM_DATABASE_URL: newPlatformUrl,
        },
      });

      const combinedOutput = `${stdout}\n${stderr}`;
      expect(combinedOutput).toContain('bizflow_app');
      expect(combinedOutput).toContain('bizflow_system');
      expect(combinedOutput).toContain('bizflow_platform');
      expect(combinedOutput).not.toContain(specialAppPw);
      expect(combinedOutput).not.toContain(specialSystemPw);
      expect(combinedOutput).not.toContain(specialPlatformPw);
      expect(combinedOutput).not.toContain('ALTER ROLE');

      // Running a second time is safe / idempotent
      const updated = await setRolePasswords({
        MIGRATION_DATABASE_URL: migrationUrl!,
        DATABASE_URL: newAppUrl,
        SYSTEM_DATABASE_URL: newSystemUrl,
        PLATFORM_DATABASE_URL: newPlatformUrl,
      });
      expect(updated).toEqual(['bizflow_app', 'bizflow_system', 'bizflow_platform']);

      // All three roles can log in with the new special-character passwords
      expect(await canLogin(newAppUrl)).toBe(true);
      expect(await canLogin(newSystemUrl)).toBe(true);
      expect(await canLogin(newPlatformUrl)).toBe(true);

      // Old passwords are refused for all three roles
      expect(await canLogin(origAppUrl!)).toBe(false);
      expect(await canLogin(origSystemUrl!)).toBe(false);
      expect(await canLogin(origPlatformUrl!)).toBe(false);
    } finally {
      // Always restore original passwords
      await setRolePasswords({
        MIGRATION_DATABASE_URL: migrationUrl!,
        DATABASE_URL: origAppUrl!,
        SYSTEM_DATABASE_URL: origSystemUrl!,
        PLATFORM_DATABASE_URL: origPlatformUrl!,
      });
    }

    // Verify restored original passwords work again
    expect(await canLogin(origAppUrl!)).toBe(true);
    expect(await canLogin(origSystemUrl!)).toBe(true);
    expect(await canLogin(origPlatformUrl!)).toBe(true);
  });
});
