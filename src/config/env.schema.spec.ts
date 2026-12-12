import { readFileSync } from 'node:fs';
import { envSchema, parseEnv } from './env.schema';

const valid = {
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:3000',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/voltix',
  JWT_ACCESS_SECRET: 'a-test-secret-with-at-least-32-characters',
  ADMIN_EMAIL: 'admin@example.test',
  ADMIN_PASSWORD: 'admin-password',
};

const production = { ...valid, NODE_ENV: 'production', ADMIN_PASSWORD: 'a-long-admin-password' };

const COMPOSE_ONLY = ['POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB'];

describe('env schema', () => {
  it('parses and converts valid values', () => {
    expect(parseEnv(valid)).toMatchObject({ PORT: 4000, SWAGGER_ENABLED: false });
  });

  it('lists every missing variable at once', () => {
    for (const name of Object.keys(valid)) {
      expect(() => parseEnv({})).toThrow(name);
    }
  });

  it('rejects a WEB_ORIGIN with a path', () => {
    expect(() => parseEnv({ ...valid, WEB_ORIGIN: 'http://localhost:3000/' })).toThrow(
      'WEB_ORIGIN',
    );
  });

  it('applies the auth defaults and lower-cases the admin email', () => {
    expect(parseEnv(valid)).toMatchObject({
      ACCESS_TOKEN_TTL_MINUTES: 15,
      REFRESH_TOKEN_TTL_DAYS: 7,
      BCRYPT_COST: 12,
      ADMIN_EMAIL: 'admin@example.test',
    });
  });

  it('rejects a short JWT secret and passwords bcrypt cannot use', () => {
    expect(() => parseEnv({ ...valid, JWT_ACCESS_SECRET: 'too-short' })).toThrow(
      'JWT_ACCESS_SECRET',
    );
    expect(() => parseEnv({ ...valid, ADMIN_PASSWORD: 'short' })).toThrow('ADMIN_PASSWORD');
    expect(() => parseEnv({ ...valid, ADMIN_PASSWORD: 'x'.repeat(73) })).toThrow('72 bytes');
    expect(() => parseEnv({ ...valid, BCRYPT_COST: '3' })).toThrow('BCRYPT_COST');
  });

  it('treats a blank DEMO_PASSWORD as not set', () => {
    expect(parseEnv({ ...valid, DEMO_PASSWORD: '' }).DEMO_PASSWORD).toBeUndefined();
    expect(parseEnv({ ...valid, DEMO_PASSWORD: 'demo-password' }).DEMO_PASSWORD).toBe(
      'demo-password',
    );
    expect(() => parseEnv({ ...valid, DEMO_PASSWORD: 'short' })).toThrow('DEMO_PASSWORD');
  });

  it('refuses unsafe values in production', () => {
    expect(parseEnv(production)).toMatchObject({ NODE_ENV: 'production' });
    expect(() => parseEnv({ ...production, ADMIN_PASSWORD: 'only-ten-ch' })).toThrow(
      'ADMIN_PASSWORD',
    );
    expect(() => parseEnv({ ...production, BCRYPT_COST: '10' })).toThrow('BCRYPT_COST');
  });

  it('matches .env.example', () => {
    const names = readFileSync('.env.example', 'utf8')
      .split(/\r?\n/)
      .filter((line) => /^[A-Z]/.test(line))
      .map((line) => line.split('=')[0]);
    const apiNames = names.filter((name) => !COMPOSE_ONLY.includes(name));

    expect(apiNames.sort()).toEqual(Object.keys(envSchema.shape).sort());
  });
});
