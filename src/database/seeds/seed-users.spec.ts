import { compare } from 'bcrypt';
import { type Env, parseEnv } from '../../config/env.schema';
import { TEST_AUTH_ENV } from '../../../test/helpers/test-env';
import { buildSeedUsers } from './seed-users';

const baseEnv = {
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:3000',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/voltix',
  ...TEST_AUTH_ENV,
};

const envWith = (extra: Record<string, string>): Env => parseEnv({ ...baseEnv, ...extra });

describe('buildSeedUsers', () => {
  it('seeds only the verified admin when DEMO_PASSWORD is not set', async () => {
    const rows = await buildSeedUsers(envWith({}));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: 'admin@example.test', role: 'ADMIN' });
    expect(rows[0].emailVerifiedAt).toBeInstanceOf(Date);
    expect(await compare(TEST_AUTH_ENV.ADMIN_PASSWORD, rows[0].passwordHash)).toBe(true);
  });

  it('adds five verified demo customers when DEMO_PASSWORD is set', async () => {
    const rows = await buildSeedUsers(envWith({ DEMO_PASSWORD: 'demo-password' }));
    const customers = rows.filter((row) => row.role === 'CUSTOMER');

    expect(customers).toHaveLength(5);
    expect(customers.every((row) => row.email === row.email.toLowerCase())).toBe(true);
    expect(customers.every((row) => row.emailVerifiedAt instanceof Date)).toBe(true);
    expect(await compare('demo-password', customers[0].passwordHash)).toBe(true);
    expect(new Set(rows.map((row) => row.email)).size).toBe(6);
  });
});
