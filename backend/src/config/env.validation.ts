import Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().default(3000),
  DATABASE_URL: Joi.string().uri().required(),
  DB_POOL_MAX: Joi.number().integer().min(1).max(100).default(10),
  DB_POOL_CONNECTION_TIMEOUT_MS: Joi.number().integer().min(500).default(5_000),
  // A second Postgres role, distinct from DATABASE_URL's `bizflow_app`:
  // BYPASSRLS, used ONLY by background/scheduled-job code that must
  // legitimately operate across every organization at once (there is no
  // per-request tenant context for a scheduled job to key RLS off of).
  // Never inject this connection into request-handling code. See
  // docs/architecture/scheduled-jobs.md.
  SYSTEM_DATABASE_URL: Joi.string().uri().required(),
  // A third Postgres role, `bizflow_platform`, strictly isolated from tenant
  // tables: holds ONLY least-privilege grants on `platform_users` and
  // `platform_audit_logs`, with zero access to any tenant table. Used
  // exclusively by `PlatformDataSourceService`. See
  // docs/architecture/platform-boundary.md.
  PLATFORM_DATABASE_URL: Joi.string().uri().required(),
  REDIS_URL: Joi.string().uri().required(),
  // Standard 5-field cron -- see docs/architecture/scheduled-jobs.md.
  OVERDUE_CHECK_CRON: Joi.string().default('0 * * * *'),
  JWT_ACCESS_SECRET: Joi.string().min(16).required(),
  JWT_REFRESH_SECRET: Joi.string().min(16).required(),
  PLATFORM_JWT_SECRET: Joi.string()
    .min(32)
    .invalid(Joi.ref('JWT_ACCESS_SECRET'), Joi.ref('JWT_REFRESH_SECRET'))
    .required(),
  JWT_ACCESS_EXPIRES_IN_SECONDS: Joi.number().default(15 * 60),
  JWT_REFRESH_EXPIRES_IN_SECONDS: Joi.number().default(7 * 24 * 60 * 60),
  AUTH_THROTTLE_TTL_MS: Joi.number().integer().positive().default(60_000),
  AUTH_THROTTLE_LIMIT: Joi.number().integer().positive().default(10),
  AUTH_REFRESH_THROTTLE_TTL_MS: Joi.number().integer().positive().default(60_000),
  AUTH_REFRESH_THROTTLE_LIMIT: Joi.number().integer().positive().default(60),
  PUBLIC_SHARE_THROTTLE_TTL_MS: Joi.number().integer().positive().default(60_000),
  PUBLIC_SHARE_THROTTLE_LIMIT: Joi.number().integer().positive().default(30),
  TRUST_PROXY_HOPS: Joi.number().integer().min(0).default(0),

  // Both default to an in-memory driver so CI/unit/e2e tests never need a
  // real S3-compatible endpoint or SMTP server -- see
  // docs/architecture/document-generation-and-delivery.md. Local dev
  // (docker-compose) and production set these to 's3'/'smtp' and provide
  // the corresponding connection details below.
  // 'local' (native, no-Docker dev): files on disk + HMAC-signed URLs
  // served by LocalFilesController -- see LocalStorageProvider.
  STORAGE_DRIVER: Joi.string().valid('s3', 'local', 'memory').default('memory'),
  STORAGE_LOCAL_DIR: Joi.string().optional(),
  STORAGE_LOCAL_SIGNING_SECRET: Joi.string().min(16).optional(),
  // Browser-reachable API base used to build local-storage download links.
  API_PUBLIC_URL: Joi.string().uri().optional(),
  // Browser-reachable frontend base URL used to build password reset and email verification links.
  APP_BASE_URL: Joi.string().uri().default('http://localhost:5173'),
  S3_ENDPOINT: Joi.string().uri().optional(),
  // The browser-facing equivalent of S3_ENDPOINT, used only for presigned
  // URLs -- see S3StorageProvider. Defaults to S3_ENDPOINT (fine in
  // production, where they're usually the same URL); docker-compose sets
  // this separately because the api container and the host browser reach
  // MinIO through different addresses.
  S3_PUBLIC_ENDPOINT: Joi.string().uri().optional(),
  S3_REGION: Joi.string().default('us-east-1'),
  S3_BUCKET: Joi.string().optional(),
  S3_ACCESS_KEY_ID: Joi.string().optional(),
  S3_SECRET_ACCESS_KEY: Joi.string().optional(),
  S3_FORCE_PATH_STYLE: Joi.boolean().default(true),

  // 'file' (native, no-Docker dev): writes each message as a .eml file to
  // EMAIL_FILE_DIR instead of sending it -- see FileEmailProvider.
  EMAIL_DRIVER: Joi.string().valid('smtp', 'file', 'memory').default('memory'),
  EMAIL_FILE_DIR: Joi.string().optional(),
  SMTP_HOST: Joi.string().optional(),
  SMTP_PORT: Joi.number().default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().optional(),
  SMTP_PASSWORD: Joi.string().optional(),
  SMTP_FROM_ADDRESS: Joi.string().default('no-reply@bizflow.example'),
  SMTP_TIMEOUT_MS: Joi.number().integer().positive().default(10_000),
  EMAIL_SEND_MAX_CONCURRENT: Joi.number().integer().positive().optional(),
  CORS_ORIGINS: Joi.string().allow('').optional(),
});

const EXAMPLE_JWT_SECRETS = new Set([
  'dev-access-secret-change-me-please-0123456789',
  'dev-refresh-secret-change-me-please-0123456789',
  'dev-platform-secret-distinct-from-tenant-0123456789',
]);

const REPO_DB_PASSWORDS = new Set([
  'bizflow',
  'bizflow_app_dev_password',
  'bizflow_system_dev_password',
  'bizflow_platform_dev_password',
]);

const BIZFLOW_EXAMPLE_EMAIL_RE = /@(?:[a-z0-9-]+\.)*bizflow\.example(?:\b|>|$)/i;

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function isLocalhostHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '::1' ||
    host === '0.0.0.0' ||
    /^127\.\d+\.\d+\.\d+$/.test(host)
  );
}

function extractUrlPassword(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.password) {
      return null;
    }
    try {
      return decodeURIComponent(parsed.password);
    } catch {
      return parsed.password;
    }
  } catch {
    return null;
  }
}

export function collectProductionEnvErrors(env: Record<string, unknown>): string[] {
  const errors: string[] = [];

  // 1. JWT secrets: >= 32 chars, distinct from each other, not .env.example values
  const jwtSecretNames = [
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'PLATFORM_JWT_SECRET',
  ] as const;

  for (const name of jwtSecretNames) {
    const val = env[name];
    if (typeof val !== 'string' || val.length < 32) {
      errors.push(`${name}: must be at least 32 characters in production`);
    } else if (EXAMPLE_JWT_SECRETS.has(val)) {
      errors.push(`${name}: must not use an example value from .env.example in production`);
    }
  }

  const accessSecret = env.JWT_ACCESS_SECRET;
  const refreshSecret = env.JWT_REFRESH_SECRET;
  const platformSecret = env.PLATFORM_JWT_SECRET;
  if (typeof accessSecret === 'string' && typeof refreshSecret === 'string' && accessSecret === refreshSecret) {
    errors.push('JWT_ACCESS_SECRET, JWT_REFRESH_SECRET: must not be equal in production');
  }
  if (typeof accessSecret === 'string' && typeof platformSecret === 'string' && accessSecret === platformSecret) {
    errors.push('JWT_ACCESS_SECRET, PLATFORM_JWT_SECRET: must not be equal in production');
  }
  if (typeof refreshSecret === 'string' && typeof platformSecret === 'string' && refreshSecret === platformSecret) {
    errors.push('JWT_REFRESH_SECRET, PLATFORM_JWT_SECRET: must not be equal in production');
  }

  // 2. Database URLs: must not use any repository password
  const dbUrlNames = [
    'DATABASE_URL',
    'SYSTEM_DATABASE_URL',
    'PLATFORM_DATABASE_URL',
    'MIGRATION_DATABASE_URL',
  ] as const;

  for (const name of dbUrlNames) {
    const rawUrl = env[name];
    if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
      continue;
    }
    const password = extractUrlPassword(rawUrl);
    if (password !== null && REPO_DB_PASSWORDS.has(password)) {
      errors.push(`${name}: must not use a development password from the repository in production`);
    }
  }

  // 3. Email settings: must use smtp, have SMTP_HOST, and not send from bizflow.example
  if (env.EMAIL_DRIVER !== 'smtp') {
    errors.push('EMAIL_DRIVER: must be "smtp" in production');
  }
  if (!isNonEmptyString(env.SMTP_HOST)) {
    errors.push('SMTP_HOST: must be set in production');
  }
  const fromAddress = env.SMTP_FROM_ADDRESS;
  if (!isNonEmptyString(fromAddress) || BIZFLOW_EXAMPLE_EMAIL_RE.test(fromAddress)) {
    errors.push('SMTP_FROM_ADDRESS: must be a real sender address (not at bizflow.example) in production');
  }

  // 4. Storage settings: must not be memory, and must have all settings for the chosen driver
  const storageDriver = env.STORAGE_DRIVER;
  if (storageDriver === 'memory' || !isNonEmptyString(storageDriver)) {
    errors.push('STORAGE_DRIVER: must not be "memory" in production');
  } else if (storageDriver === 's3') {
    const requiredS3 = [
      'S3_ENDPOINT',
      'S3_BUCKET',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
      'S3_REGION',
    ] as const;
    for (const key of requiredS3) {
      if (!isNonEmptyString(env[key])) {
        errors.push(`${key}: must be set when STORAGE_DRIVER=s3 in production`);
      }
    }
  } else if (storageDriver === 'local') {
    const requiredLocal = [
      'STORAGE_LOCAL_DIR',
      'STORAGE_LOCAL_SIGNING_SECRET',
      'API_PUBLIC_URL',
    ] as const;
    for (const key of requiredLocal) {
      if (!isNonEmptyString(env[key])) {
        errors.push(`${key}: must be set when STORAGE_DRIVER=local in production`);
      }
    }
  }

  // 5. APP_BASE_URL: must be https and not localhost
  const appBaseUrl = env.APP_BASE_URL;
  if (!isNonEmptyString(appBaseUrl)) {
    errors.push('APP_BASE_URL: must be set to an https URL in production');
  } else {
    try {
      const parsed = new URL(appBaseUrl);
      if (parsed.protocol !== 'https:') {
        errors.push('APP_BASE_URL: must use https in production');
      }
      if (isLocalhostHost(parsed.hostname)) {
        errors.push('APP_BASE_URL: must not point at localhost in production');
      }
    } catch {
      errors.push('APP_BASE_URL: must be a valid https URL in production');
    }
  }

  // 6. CORS_ORIGINS: non-empty, no "*", no localhost
  const corsRaw = env.CORS_ORIGINS;
  const origins = isNonEmptyString(corsRaw)
    ? corsRaw
        .split(',')
        .map((o) => o.trim())
        .filter((o) => o.length > 0)
    : [];

  if (origins.length === 0) {
    errors.push('CORS_ORIGINS: must be set in production');
  } else {
    let hasWildcard = false;
    let hasLocalhost = false;
    for (const origin of origins) {
      if (origin === '*') {
        hasWildcard = true;
        continue;
      }
      try {
        const parsed = new URL(origin);
        if (isLocalhostHost(parsed.hostname)) {
          hasLocalhost = true;
        }
      } catch {
        if (/localhost|127\.0\.0\.1|::1/i.test(origin)) {
          hasLocalhost = true;
        }
      }
    }
    if (hasWildcard) {
      errors.push('CORS_ORIGINS: must not contain "*" in production');
    }
    if (hasLocalhost) {
      errors.push('CORS_ORIGINS: must not contain a localhost origin in production');
    }
  }

  return errors;
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const { error, value } = envValidationSchema.validate(config, {
    abortEarly: false,
    allowUnknown: true,
  });

  const validated = (value ?? {}) as Record<string, unknown>;
  const errors: string[] = [];

  if (error) {
    for (const detail of error.details) {
      const sanitized = detail.message.replace(/ with value ".*?"/g, '');
      errors.push(sanitized);
    }
  }

  if (validated.NODE_ENV === 'production') {
    errors.push(...collectProductionEnvErrors(validated));
  }

  if (errors.length > 0) {
    throw new Error(
      `Invalid environment configuration:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
    );
  }

  return validated;
}
