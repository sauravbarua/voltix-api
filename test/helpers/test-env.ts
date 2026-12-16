/**
 * Settings every test process gets (see vitest.config.mts). The low bcrypt cost keeps password
 * hashing fast. REDIS_URL points at a closed port on purpose: tests that need Redis start their
 * own container and override it.
 */
export const TEST_ENV = {
  REDIS_URL: 'redis://127.0.0.1:1',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  MAIL_FROM: 'Voltix <no-reply@voltix.test>',
  JWT_ACCESS_SECRET: 'test-only-secret-that-is-at-least-32-characters-long',
  OTP_HMAC_SECRET: 'test-only-otp-secret-that-is-at-least-32-characters',
  GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:3000/auth/google/callback',
  STRIPE_SECRET_KEY: 'sk_test_voltix_tests_only',
  STRIPE_WEBHOOK_SECRET: 'whsec_voltix_tests_only',
  CLOUDINARY_CLOUD_NAME: 'voltix-tests',
  CLOUDINARY_API_KEY: '000000000000000',
  CLOUDINARY_API_SECRET: 'cloudinary-tests-only',
  ADMIN_EMAIL: 'admin@example.test',
  ADMIN_PASSWORD: 'test-admin-password',
  BCRYPT_COST: '4',
};
