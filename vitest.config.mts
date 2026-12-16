import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    // The first run pulls a Postgres image; later runs only start a container.
    hookTimeout: 300_000,
    testTimeout: 30_000,
    // The app refuses to start without these, so every test process gets them.
    // Keep identical to TEST_ENV in test/helpers/test-env.ts.
    env: {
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
      ADMIN_PASSWORD: 'admin-password',
      BCRYPT_COST: '4',
    },
    coverage: {
      provider: 'v8',
      // Listing the sources reports the files no test imports as well, not only the ones that ran.
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/main.ts', 'src/worker.ts', 'src/openapi-export.ts'],
      reporter: ['text-summary', 'html', 'lcov'],
    },
  },
  // SWC emits the decorator metadata that Nest's dependency injection needs.
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
