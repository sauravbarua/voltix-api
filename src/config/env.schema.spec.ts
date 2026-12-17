import { readFileSync } from 'node:fs';
import { envSchema, parseEnv } from './env.schema';

const valid = {
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:3000',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/voltix',
  REDIS_URL: 'redis://localhost:6379',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  MAIL_FROM: 'Voltix <no-reply@voltix.test>',
  JWT_ACCESS_SECRET: 'a-test-secret-with-at-least-32-characters',
  OTP_HMAC_SECRET: 'another-test-secret-with-at-least-32-chars',
  GOOGLE_CLIENT_ID: 'test-client-id',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:3000/auth/google/callback',
  STRIPE_SECRET_KEY: 'sk_test_abc123',
  STRIPE_WEBHOOK_SECRET: 'whsec_abc123',
  CLOUDINARY_CLOUD_NAME: 'voltix-test',
  CLOUDINARY_API_KEY: '123456789012345',
  CLOUDINARY_API_SECRET: 'cloudinary-secret',
  ADMIN_EMAIL: 'Admin@Example.test',
  ADMIN_PASSWORD: 'admin-password',
};

const production = {
  ...valid,
  NODE_ENV: 'production',
  ADMIN_PASSWORD: 'a-long-admin-password',
  SMTP_USER: 'sender@example.test',
  SMTP_PASS: 'an-app-password',
};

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

  it('reads the OTP and Google settings', () => {
    expect(parseEnv(valid)).toMatchObject({
      OTP_HMAC_SECRET: 'another-test-secret-with-at-least-32-chars',
      GOOGLE_REDIRECT_URI: 'http://localhost:3000/auth/google/callback',
    });
  });

  it('rejects a short OTP secret, a blank Google client and a redirect URI outside WEB_ORIGIN', () => {
    expect(() => parseEnv({ ...valid, OTP_HMAC_SECRET: 'too-short' })).toThrow('OTP_HMAC_SECRET');
    expect(() => parseEnv({ ...valid, GOOGLE_CLIENT_ID: '' })).toThrow('GOOGLE_CLIENT_ID');
    expect(() => parseEnv({ ...valid, GOOGLE_CLIENT_SECRET: '' })).toThrow('GOOGLE_CLIENT_SECRET');
    expect(() => parseEnv({ ...valid, GOOGLE_REDIRECT_URI: 'ftp://localhost:3000/cb' })).toThrow(
      'GOOGLE_REDIRECT_URI',
    );
    expect(() =>
      parseEnv({ ...valid, GOOGLE_REDIRECT_URI: 'https://evil.test/auth/google/callback' }),
    ).toThrow('must be a page of WEB_ORIGIN');
  });

  it('applies the cart defaults and reads overrides', () => {
    expect(parseEnv(valid)).toMatchObject({
      CART_TTL_DAYS: 30,
      SHIPPING_FEE_CENTS: 490,
      FREE_SHIPPING_THRESHOLD_CENTS: 5000,
    });
    expect(
      parseEnv({
        ...valid,
        CART_TTL_DAYS: '7',
        SHIPPING_FEE_CENTS: '0',
        FREE_SHIPPING_THRESHOLD_CENTS: '10000',
      }),
    ).toMatchObject({
      CART_TTL_DAYS: 7,
      SHIPPING_FEE_CENTS: 0,
      FREE_SHIPPING_THRESHOLD_CENTS: 10000,
    });
  });

  it('rejects a cart lifetime outside 1 to 365 days and negative or fractional money', () => {
    expect(() => parseEnv({ ...valid, CART_TTL_DAYS: '0' })).toThrow('CART_TTL_DAYS');
    expect(() => parseEnv({ ...valid, CART_TTL_DAYS: '366' })).toThrow('CART_TTL_DAYS');
    expect(() => parseEnv({ ...valid, SHIPPING_FEE_CENTS: '-1' })).toThrow('SHIPPING_FEE_CENTS');
    expect(() => parseEnv({ ...valid, FREE_SHIPPING_THRESHOLD_CENTS: '49.5' })).toThrow(
      'FREE_SHIPPING_THRESHOLD_CENTS',
    );
  });

  it('reads the Stripe key and the reservation time, 30 minutes by default', () => {
    expect(parseEnv(valid)).toMatchObject({
      STRIPE_SECRET_KEY: 'sk_test_abc123',
      CHECKOUT_RESERVATION_MINUTES: 30,
    });
    expect(
      parseEnv({ ...valid, CHECKOUT_RESERVATION_MINUTES: '90' }).CHECKOUT_RESERVATION_MINUTES,
    ).toBe(90);
  });

  it('rejects a reservation outside what Stripe allows (30 minutes to 23 hours here)', () => {
    expect(() => parseEnv({ ...valid, CHECKOUT_RESERVATION_MINUTES: '29' })).toThrow(
      'CHECKOUT_RESERVATION_MINUTES',
    );
    expect(() => parseEnv({ ...valid, CHECKOUT_RESERVATION_MINUTES: '1381' })).toThrow(
      'CHECKOUT_RESERVATION_MINUTES',
    );
    expect(() => parseEnv({ ...valid, CHECKOUT_RESERVATION_MINUTES: '45.5' })).toThrow(
      'CHECKOUT_RESERVATION_MINUTES',
    );
  });

  it('accepts only a Stripe secret key, and refuses a live one in production', () => {
    expect(() => parseEnv({ ...valid, STRIPE_SECRET_KEY: 'pk_test_abc123' })).toThrow(
      'STRIPE_SECRET_KEY',
    );
    expect(() => parseEnv({ ...valid, STRIPE_SECRET_KEY: '' })).toThrow('STRIPE_SECRET_KEY');
    expect(parseEnv({ ...valid, STRIPE_SECRET_KEY: 'sk_live_abc123' })).toMatchObject({
      NODE_ENV: 'test',
    });
    expect(() => parseEnv({ ...production, STRIPE_SECRET_KEY: 'sk_live_abc123' })).toThrow(
      'test mode only',
    );
  });

  it('accepts only a Stripe webhook signing secret', () => {
    expect(parseEnv(valid).STRIPE_WEBHOOK_SECRET).toBe('whsec_abc123');
    expect(() => parseEnv({ ...valid, STRIPE_WEBHOOK_SECRET: 'sk_test_abc123' })).toThrow(
      'STRIPE_WEBHOOK_SECRET',
    );
    expect(() => parseEnv({ ...valid, STRIPE_WEBHOOK_SECRET: '' })).toThrow(
      'STRIPE_WEBHOOK_SECRET',
    );
  });

  it('reads the Redis and mail settings, and treats blank SMTP credentials as not set', () => {
    expect(parseEnv({ ...valid, SMTP_USER: '', SMTP_PASS: '' })).toMatchObject({
      REDIS_URL: 'redis://localhost:6379',
      SMTP_PORT: 1025,
      SMTP_SECURE: false,
      SMTP_USER: undefined,
      SMTP_PASS: undefined,
    });
    expect(parseEnv({ ...valid, SMTP_SECURE: 'true' }).SMTP_SECURE).toBe(true);
  });

  it('rejects a bad Redis URL, a bad mail address and half a set of SMTP credentials', () => {
    expect(() => parseEnv({ ...valid, REDIS_URL: 'http://localhost:6379' })).toThrow('REDIS_URL');
    expect(() => parseEnv({ ...valid, REDIS_URL: 'redis://localhost:6379/cache' })).toThrow(
      'REDIS_URL',
    );
    expect(() => parseEnv({ ...valid, MAIL_FROM: 'Voltix' })).toThrow('MAIL_FROM');
    expect(() => parseEnv({ ...valid, SMTP_USER: 'sender@example.test' })).toThrow('SMTP_PASS');
  });

  it('refuses unsafe values in production', () => {
    expect(parseEnv(production)).toMatchObject({ NODE_ENV: 'production' });
    expect(() => parseEnv({ ...production, ADMIN_PASSWORD: 'only-ten-ch' })).toThrow(
      'ADMIN_PASSWORD',
    );
    expect(() => parseEnv({ ...production, BCRYPT_COST: '10' })).toThrow('BCRYPT_COST');
    expect(() => parseEnv({ ...production, SWAGGER_ENABLED: 'true' })).toThrow('SWAGGER_ENABLED');
  });

  it('requires SMTP credentials in production', () => {
    expect(() => parseEnv({ ...production, SMTP_USER: '', SMTP_PASS: '' })).toThrow('SMTP_USER');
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
