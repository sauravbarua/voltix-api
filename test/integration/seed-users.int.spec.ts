import { eq } from 'drizzle-orm';
import { compare } from 'bcrypt';
import { parseEnv } from '../../src/config/env.schema';
import { users } from '../../src/database/schema';
import { buildSeedUsers, seedUsers } from '../../src/database/seeds/seed-users';
import { connect } from '../helpers/test-db-client';
import { TEST_AUTH_ENV } from '../helpers/test-env';
import { startTestDatabase } from '../helpers/test-database';

const env = parseEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:3000',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/voltix',
  ...TEST_AUTH_ENV,
  DEMO_PASSWORD: 'demo-password',
});

describe('seedUsers', () => {
  let database: Awaited<ReturnType<typeof startTestDatabase>>;
  let client: ReturnType<typeof connect>;

  beforeAll(async () => {
    database = await startTestDatabase();
    client = connect(database.url);
  });
  afterAll(async () => {
    await client?.pool.end();
    await database?.stop();
  });

  it('inserts the admin and 5 demo customers, once: a second run adds nothing and keeps the password', async () => {
    const rows = await buildSeedUsers(env);
    const inserted = await client.db.transaction((tx) => seedUsers(tx, rows));
    expect(inserted).toBe(6);

    // A different password on the second run must not overwrite the first.
    const again = await buildSeedUsers({ ...env, ADMIN_PASSWORD: 'a-completely-different-one' });
    expect(await client.db.transaction((tx) => seedUsers(tx, again))).toBe(0);

    const [admin] = await client.db.select().from(users).where(eq(users.email, env.ADMIN_EMAIL));
    expect(admin).toMatchObject({ role: 'ADMIN' });
    expect(admin.emailVerifiedAt).not.toBeNull();
    expect(await compare(env.ADMIN_PASSWORD, admin.passwordHash)).toBe(true);
    expect(await client.db.$count(users)).toBe(6);
  });
});
