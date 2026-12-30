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
});
