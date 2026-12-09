import { describe, expect, it } from 'vitest';
import { DEV_DEFAULTS, validateEnv } from './env';

const DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';

describe('validateEnv', () => {
  it('applies defaults', () => {
    const env = validateEnv({ DATABASE_URL });
    expect(env.API_PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:8100', 'http://localhost:4200']);
    expect(env.MAIL_TRANSPORT).toBe('console');
    expect(env.GOOGLE_CLIENT_IDS).toEqual([]);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
  });

  it('parses comma-separated lists, numbers and booleans', () => {
    const env = validateEnv({
      DATABASE_URL,
      API_PORT: '8080',
      CORS_ORIGINS: 'https://a.test, https://b.test,',
      GOOGLE_CLIENT_IDS: 'web.apps.googleusercontent.com,android.apps.googleusercontent.com',
      SMTP_SECURE: 'true',
    });
    expect(env.API_PORT).toBe(8080);
    expect(env.CORS_ORIGINS).toEqual(['https://a.test', 'https://b.test']);
    expect(env.GOOGLE_CLIENT_IDS).toHaveLength(2);
    expect(env.SMTP_SECURE).toBe(true);
  });

  it('reads how many proxies sit in front of the API and the database pool (ADR-085)', () => {
    expect(validateEnv({ DATABASE_URL }).TRUST_PROXY).toBe(0);
    expect(validateEnv({ DATABASE_URL, TRUST_PROXY: 'false' }).TRUST_PROXY).toBe(0);
    expect(validateEnv({ DATABASE_URL, TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(1);
    expect(validateEnv({ DATABASE_URL, TRUST_PROXY: '2' }).TRUST_PROXY).toBe(2);
    expect(() => validateEnv({ DATABASE_URL, TRUST_PROXY: 'potser' })).toThrow(/TRUST_PROXY/);
    expect(() => validateEnv({ DATABASE_URL, TRUST_PROXY: '-1' })).toThrow(/TRUST_PROXY/);
    expect(validateEnv({ DATABASE_URL }).DATABASE_POOL_SIZE).toBe(10);
    expect(validateEnv({ DATABASE_URL, DATABASE_POOL_SIZE: '4' }).DATABASE_POOL_SIZE).toBe(4);
    expect(() => validateEnv({ DATABASE_URL, DATABASE_POOL_SIZE: '0' })).toThrow(
      /DATABASE_POOL_SIZE/,
    );
  });

  it('rejects invalid values with a readable message', () => {
    expect(() => validateEnv({ DATABASE_URL, API_PORT: 'abc' })).toThrow(/API_PORT/);
    expect(() => validateEnv({ DATABASE_URL, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ DATABASE_URL: 'mysql://x' })).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ DATABASE_URL, DATA_ENCRYPTION_KEY: 'c2hvcnQ=' })).toThrow(
      /DATA_ENCRYPTION_KEY/,
    );
  });

  it('refuses development secrets and the memory mailer in production', () => {
    const error = (() => {
      try {
        validateEnv({ DATABASE_URL, NODE_ENV: 'production', MAIL_TRANSPORT: 'memory' });
      } catch (e) {
        return (e as Error).message;
      }
      return '';
    })();
    expect(error).toMatch(/JWT_ACCESS_SECRET/);
    expect(error).toMatch(/DATA_ENCRYPTION_KEY/);
    expect(error).toMatch(/MAIL_TRANSPORT/);

    const env = validateEnv({
      DATABASE_URL,
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'x'.repeat(48),
      DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    });
    expect(env.JWT_ACCESS_SECRET).not.toBe(DEV_DEFAULTS.JWT_ACCESS_SECRET);
  });
});
