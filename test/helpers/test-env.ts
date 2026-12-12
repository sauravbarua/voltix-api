/**
 * Auth settings every test process gets (see vitest.config.mts). The low bcrypt cost keeps
 * password hashing fast; the secret is only for tests.
 */
export const TEST_AUTH_ENV = {
  JWT_ACCESS_SECRET: 'test-only-secret-that-is-at-least-32-characters-long',
  ADMIN_EMAIL: 'admin@example.test',
  ADMIN_PASSWORD: 'admin-password',
  BCRYPT_COST: '4',
};
