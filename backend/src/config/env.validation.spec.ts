import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation.js';

function validProductionEnv(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    NODE_ENV: 'production',
    PORT: '3000',
    DATABASE_URL: 'postgres://bizflow_app:ProdAppPass_9x%232026@db.prod.internal:5432/bizflow',
    SYSTEM_DATABASE_URL: 'postgres://bizflow_system:ProdSysPass_8y%232026@db.prod.internal:5432/bizflow',
    PLATFORM_DATABASE_URL: 'postgres://bizflow_platform:ProdPlatPass_7z%232026@db.prod.internal:5432/bizflow',
    REDIS_URL: 'redis://redis.prod.internal:6379',
    JWT_ACCESS_SECRET: 'prod-access-secret-generated-randomly-a1b2c3d4e5f6',
    JWT_REFRESH_SECRET: 'prod-refresh-secret-generated-randomly-f6e5d4c3b2a1',
    PLATFORM_JWT_SECRET: 'prod-platform-secret-generated-randomly-998877665544',
    EMAIL_DRIVER: 'smtp',
    SMTP_HOST: 'smtp.postmarkapp.com',
    SMTP_PORT: '587',
    SMTP_FROM_ADDRESS: 'no-reply@acme-bizflow.com',
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: 'https://s3.eu-central-1.amazonaws.com',
    S3_REGION: 'eu-central-1',
    S3_BUCKET: 'acme-bizflow-docs',
    S3_ACCESS_KEY_ID: 'AKIAEXAMPLEPRODKEY',
    S3_SECRET_ACCESS_KEY: 'prod-s3-secret-key-value-example-123456',
    APP_BASE_URL: 'https://app.acme-bizflow.com',
    CORS_ORIGINS: 'https://app.acme-bizflow.com',
    ...overrides,
  };
}

describe('validateEnv — production safety rules', () => {
  it('accepts a valid production configuration (s3 storage)', () => {
    const result = validateEnv(validProductionEnv());
    expect(result.NODE_ENV).toBe('production');
    expect(result.EMAIL_DRIVER).toBe('smtp');
    expect(result.STORAGE_DRIVER).toBe('s3');
  });

  it('accepts a valid production configuration (local storage)', () => {
    const result = validateEnv(
      validProductionEnv({
        STORAGE_DRIVER: 'local',
        STORAGE_LOCAL_DIR: '/var/lib/bizflow/documents',
        STORAGE_LOCAL_SIGNING_SECRET: 'prod-local-signing-secret-0123456789abcdef',
        API_PUBLIC_URL: 'https://api.acme-bizflow.com/api/v1',
        S3_ENDPOINT: undefined,
        S3_BUCKET: undefined,
        S3_ACCESS_KEY_ID: undefined,
        S3_SECRET_ACCESS_KEY: undefined,
      }),
    );
    expect(result.STORAGE_DRIVER).toBe('local');
  });

  describe('JWT secrets', () => {
    it('rejects JWT_ACCESS_SECRET shorter than 32 characters without printing its value', () => {
      const secret = 'short-access-secret-1234';
      expect(() => validateEnv(validProductionEnv({ JWT_ACCESS_SECRET: secret }))).toThrowError(
        /JWT_ACCESS_SECRET/,
      );
      try {
        validateEnv(validProductionEnv({ JWT_ACCESS_SECRET: secret }));
      } catch (err) {
        expect((err as Error).message).not.toContain(secret);
      }
    });

    it('rejects JWT_REFRESH_SECRET shorter than 32 characters without printing its value', () => {
      const secret = 'short-refresh-secret-123';
      expect(() => validateEnv(validProductionEnv({ JWT_REFRESH_SECRET: secret }))).toThrowError(
        /JWT_REFRESH_SECRET/,
      );
      try {
        validateEnv(validProductionEnv({ JWT_REFRESH_SECRET: secret }));
      } catch (err) {
        expect((err as Error).message).not.toContain(secret);
      }
    });

    it('rejects PLATFORM_JWT_SECRET shorter than 32 characters without printing its value', () => {
      const secret = 'short-platform-secret-12';
      expect(() => validateEnv(validProductionEnv({ PLATFORM_JWT_SECRET: secret }))).toThrowError(
        /PLATFORM_JWT_SECRET/,
      );
      try {
        validateEnv(validProductionEnv({ PLATFORM_JWT_SECRET: secret }));
      } catch (err) {
        expect((err as Error).message).not.toContain(secret);
      }
    });

    it('rejects JWT_ACCESS_SECRET equal to JWT_REFRESH_SECRET', () => {
      const same = 'same-secret-used-for-both-access-and-refresh-123456';
      expect(() =>
        validateEnv(
          validProductionEnv({ JWT_ACCESS_SECRET: same, JWT_REFRESH_SECRET: same }),
        ),
      ).toThrowError(/JWT_ACCESS_SECRET.*JWT_REFRESH_SECRET/);
    });

    it('rejects JWT_ACCESS_SECRET equal to PLATFORM_JWT_SECRET', () => {
      const same = 'same-secret-used-for-access-and-platform-12345678';
      expect(() =>
        validateEnv(
          validProductionEnv({ JWT_ACCESS_SECRET: same, PLATFORM_JWT_SECRET: same }),
        ),
      ).toThrowError(/PLATFORM_JWT_SECRET/);
    });

    it('rejects JWT_REFRESH_SECRET equal to PLATFORM_JWT_SECRET', () => {
      const same = 'same-secret-used-for-refresh-and-platform-12345678';
      expect(() =>
        validateEnv(
          validProductionEnv({ JWT_REFRESH_SECRET: same, PLATFORM_JWT_SECRET: same }),
        ),
      ).toThrowError(/PLATFORM_JWT_SECRET/);
    });

    it.each([
      ['JWT_ACCESS_SECRET', 'dev-access-secret-change-me-please-0123456789'],
      ['JWT_REFRESH_SECRET', 'dev-refresh-secret-change-me-please-0123456789'],
      ['PLATFORM_JWT_SECRET', 'dev-platform-secret-distinct-from-tenant-0123456789'],
    ])('rejects example %s from .env.example without printing its value', (key, exampleValue) => {
      try {
        validateEnv(validProductionEnv({ [key]: exampleValue }));
        expect.fail('Expected validateEnv to throw');
      } catch (err) {
        const msg = (err as Error).message;
        expect(msg).toContain(key);
        expect(msg).not.toContain(exampleValue);
      }
    });
  });

  describe('Database URLs', () => {
    it.each([
      ['DATABASE_URL', 'bizflow_app_dev_password'],
      ['DATABASE_URL', 'bizflow'],
      ['SYSTEM_DATABASE_URL', 'bizflow_system_dev_password'],
      ['PLATFORM_DATABASE_URL', 'bizflow_platform_dev_password'],
      ['MIGRATION_DATABASE_URL', 'bizflow'],
    ])('rejects %s using repository password without printing the password', (key, password) => {
      const url = `postgres://user:${password}@db.prod.internal:5432/bizflow`;
      try {
        validateEnv(validProductionEnv({ [key]: url }));
        expect.fail('Expected validateEnv to throw');
      } catch (err) {
        const msg = (err as Error).message;
        expect(msg).toContain(key);
        expect(msg).not.toContain(password);
      }
    });
  });

  describe('Email settings', () => {
    it('rejects EMAIL_DRIVER other than smtp', () => {
      expect(() => validateEnv(validProductionEnv({ EMAIL_DRIVER: 'memory' }))).toThrowError(
        /EMAIL_DRIVER/,
      );
      expect(() => validateEnv(validProductionEnv({ EMAIL_DRIVER: 'file' }))).toThrowError(
        /EMAIL_DRIVER/,
      );
    });

    it('rejects missing SMTP_HOST', () => {
      expect(() => validateEnv(validProductionEnv({ SMTP_HOST: undefined }))).toThrowError(
        /SMTP_HOST/,
      );
    });

    it('rejects SMTP_FROM_ADDRESS at bizflow.example', () => {
      expect(() =>
        validateEnv(validProductionEnv({ SMTP_FROM_ADDRESS: 'no-reply@bizflow.example' })),
      ).toThrowError(/SMTP_FROM_ADDRESS/);
      expect(() =>
        validateEnv(validProductionEnv({ SMTP_FROM_ADDRESS: 'BizFlow <billing@bizflow.example>' })),
      ).toThrowError(/SMTP_FROM_ADDRESS/);
      expect(() =>
        validateEnv(validProductionEnv({ SMTP_FROM_ADDRESS: undefined })),
      ).toThrowError(/SMTP_FROM_ADDRESS/);
    });
  });

  describe('Storage settings', () => {
    it('rejects STORAGE_DRIVER=memory', () => {
      expect(() => validateEnv(validProductionEnv({ STORAGE_DRIVER: 'memory' }))).toThrowError(
        /STORAGE_DRIVER/,
      );
    });

    it.each(['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])(
      'rejects STORAGE_DRIVER=s3 when %s is missing',
      (key) => {
        expect(() => validateEnv(validProductionEnv({ [key]: undefined }))).toThrowError(
          new RegExp(key),
        );
      },
    );

    it.each(['STORAGE_LOCAL_DIR', 'STORAGE_LOCAL_SIGNING_SECRET', 'API_PUBLIC_URL'])(
      'rejects STORAGE_DRIVER=local when %s is missing',
      (key) => {
        const baseLocal = validProductionEnv({
          STORAGE_DRIVER: 'local',
          STORAGE_LOCAL_DIR: '/var/lib/bizflow/documents',
          STORAGE_LOCAL_SIGNING_SECRET: 'prod-local-signing-secret-0123456789abcdef',
          API_PUBLIC_URL: 'https://api.acme-bizflow.com/api/v1',
          [key]: undefined,
        });
        expect(() => validateEnv(baseLocal)).toThrowError(new RegExp(key));
      },
    );
  });

  describe('APP_BASE_URL and CORS_ORIGINS', () => {
    it('rejects APP_BASE_URL that is not https', () => {
      expect(() =>
        validateEnv(validProductionEnv({ APP_BASE_URL: 'http://app.acme-bizflow.com' })),
      ).toThrowError(/APP_BASE_URL/);
    });

    it('rejects APP_BASE_URL pointing at localhost', () => {
      expect(() =>
        validateEnv(validProductionEnv({ APP_BASE_URL: 'https://localhost:5173' })),
      ).toThrowError(/APP_BASE_URL/);
      expect(() =>
        validateEnv(validProductionEnv({ APP_BASE_URL: 'https://127.0.0.1:5173' })),
      ).toThrowError(/APP_BASE_URL/);
    });

    it('rejects empty or missing CORS_ORIGINS', () => {
      expect(() => validateEnv(validProductionEnv({ CORS_ORIGINS: undefined }))).toThrowError(
        /CORS_ORIGINS/,
      );
      expect(() => validateEnv(validProductionEnv({ CORS_ORIGINS: '   ' }))).toThrowError(
        /CORS_ORIGINS/,
      );
    });

    it('rejects wildcard * in CORS_ORIGINS', () => {
      expect(() => validateEnv(validProductionEnv({ CORS_ORIGINS: '*' }))).toThrowError(
        /CORS_ORIGINS/,
      );
      expect(() =>
        validateEnv(validProductionEnv({ CORS_ORIGINS: 'https://app.acme-bizflow.com, *' })),
      ).toThrowError(/CORS_ORIGINS/);
    });

    it('rejects localhost in CORS_ORIGINS', () => {
      expect(() =>
        validateEnv(validProductionEnv({ CORS_ORIGINS: 'http://localhost:5173' })),
      ).toThrowError(/CORS_ORIGINS/);
      expect(() =>
        validateEnv(
          validProductionEnv({
            CORS_ORIGINS: 'https://app.acme-bizflow.com,https://127.0.0.1:5173',
          }),
        ),
      ).toThrowError(/CORS_ORIGINS/);
    });
  });

  it('reports every bad setting in a single error without leaking any secret value', () => {
    const badAccess = 'too-short-secret-val';
    const badDbPass = 'bizflow_app_dev_password';
    try {
      validateEnv(
        validProductionEnv({
          JWT_ACCESS_SECRET: badAccess,
          DATABASE_URL: `postgres://bizflow_app:${badDbPass}@db.prod.internal:5432/bizflow`,
          EMAIL_DRIVER: 'memory',
          SMTP_HOST: undefined,
          SMTP_FROM_ADDRESS: 'no-reply@bizflow.example',
          STORAGE_DRIVER: 'memory',
          APP_BASE_URL: 'http://localhost:5173',
          CORS_ORIGINS: '*',
        }),
      );
      expect.fail('Expected validateEnv to throw');
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).toContain('JWT_ACCESS_SECRET');
      expect(msg).toContain('DATABASE_URL');
      expect(msg).toContain('EMAIL_DRIVER');
      expect(msg).toContain('SMTP_HOST');
      expect(msg).toContain('SMTP_FROM_ADDRESS');
      expect(msg).toContain('STORAGE_DRIVER');
      expect(msg).toContain('APP_BASE_URL');
      expect(msg).toContain('CORS_ORIGINS');
      expect(msg).not.toContain(badAccess);
      expect(msg).not.toContain(badDbPass);
    }
  });

  it.each(['development', 'test'])('allows dev defaults and example values in %s', (nodeEnv) => {
    const result = validateEnv({
      NODE_ENV: nodeEnv,
      DATABASE_URL: 'postgres://bizflow_app:bizflow_app_dev_password@localhost:5432/bizflow',
      SYSTEM_DATABASE_URL: 'postgres://bizflow_system:bizflow_system_dev_password@localhost:5432/bizflow',
      PLATFORM_DATABASE_URL: 'postgres://bizflow_platform:bizflow_platform_dev_password@localhost:5432/bizflow',
      REDIS_URL: 'redis://localhost:6379',
      JWT_ACCESS_SECRET: 'dev-access-secret-change-me-please-0123456789',
      JWT_REFRESH_SECRET: 'dev-refresh-secret-change-me-please-0123456789',
      PLATFORM_JWT_SECRET: 'dev-platform-secret-distinct-from-tenant-0123456789',
    });
    expect(result.NODE_ENV).toBe(nodeEnv);
    expect(result.EMAIL_DRIVER).toBe('memory');
    expect(result.STORAGE_DRIVER).toBe('memory');
  });
});
