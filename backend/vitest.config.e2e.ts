import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

// Isolate local E2E runs onto the dedicated `bizflow_test` database so they
// never share rows or race the live dev server's overdue-invoice cron on
// `bizflow`. CI (which spins up a single ephemeral Postgres container) sets
// `DATABASE_URL` / `SYSTEM_DATABASE_URL` directly and overrides these.
const e2eDatabaseUrl =
  process.env.E2E_DATABASE_URL ??
  (process.env.CI
    ? process.env.DATABASE_URL
    : 'postgres://bizflow_app:bizflow_app_dev_password@localhost:5432/bizflow_test');

const e2eSystemDatabaseUrl =
  process.env.E2E_SYSTEM_DATABASE_URL ??
  (process.env.CI
    ? process.env.SYSTEM_DATABASE_URL
    : 'postgres://bizflow_system:bizflow_system_dev_password@localhost:5432/bizflow_test');

const e2ePlatformDatabaseUrl =
  process.env.E2E_PLATFORM_DATABASE_URL ??
  (process.env.CI
    ? process.env.PLATFORM_DATABASE_URL
    : 'postgres://bizflow_platform:bizflow_platform_dev_password@localhost:5432/bizflow_test');

const e2ePlatformJwtSecret =
  process.env.PLATFORM_JWT_SECRET ??
  'e2e-platform-jwt-secret-distinct-from-tenant-secrets-0123456789';

const sharedE2eEnv = {
  STORAGE_DRIVER: 'memory',
  EMAIL_DRIVER: 'memory',
  ...(e2eDatabaseUrl ? { DATABASE_URL: e2eDatabaseUrl } : {}),
  ...(e2eSystemDatabaseUrl ? { SYSTEM_DATABASE_URL: e2eSystemDatabaseUrl } : {}),
  ...(e2ePlatformDatabaseUrl ? { PLATFORM_DATABASE_URL: e2ePlatformDatabaseUrl } : {}),
  PLATFORM_JWT_SECRET: e2ePlatformJwtSecret,
  // Disable background cron ticks during E2E runs (the overdue-job E2E
  // test invokes OverdueInvoicesService directly).
  OVERDUE_CHECK_CRON: '0 0 1 1 *',
  // High auth rate limit by default so E2E fixtures registering many users
  // never flake; the dedicated rate-limit E2E test overrides this locally.
  AUTH_THROTTLE_TTL_MS: '60000',
  AUTH_THROTTLE_LIMIT: '1000',
  AUTH_REFRESH_THROTTLE_TTL_MS: '60000',
  AUTH_REFRESH_THROTTLE_LIMIT: '1000',
  PUBLIC_SHARE_THROTTLE_TTL_MS: '60000',
  PUBLIC_SHARE_THROTTLE_LIMIT: '1000',
};

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    testTimeout: 30000,
    hookTimeout: 30000,
    // Tests assert on the in-memory adapters (e.g. MemoryEmailProvider's
    // sentMessages), so force them regardless of the native dev .env's
    // local/file drivers. Process env wins over .env in ConfigModule.
    env: sharedE2eEnv,
    projects: [
      {
        extends: true,
        test: {
          name: 'e2e',
          include: ['**/*.e2e-spec.ts'],
          exclude: [
            '**/platform-organizations.e2e-spec.ts',
            '**/set-role-passwords.e2e-spec.ts',
            '**/node_modules/**',
          ],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e-platform-orgs',
          include: ['**/platform-organizations.e2e-spec.ts'],
          sequence: { groupOrder: 1 },
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e-role-passwords',
          include: ['**/set-role-passwords.e2e-spec.ts'],
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
