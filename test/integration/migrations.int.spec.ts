import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Pool } from 'pg';
import { applyMigrations } from '../../src/database/apply-migrations';

describe('applyMigrations', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine').start();
    await applyMigrations(container.getConnectionUri());
    pool = new Pool({ connectionString: container.getConnectionUri() });
    // Stopping the container ends the idle connections, which the pool reports as an error event.
    pool.on('error', () => undefined);
  }, 120_000);

  afterAll(async () => {
    await pool.end();
    await container.stop();
  });

  it('creates the extensions the search needs', async () => {
    const { rows } = await pool.query<{ extname: string }>('SELECT extname FROM pg_extension');
    expect(rows.map((row) => row.extname)).toEqual(expect.arrayContaining(['pg_trgm', 'unaccent']));
  });

  it('creates the main tables', async () => {
    const { rows } = await pool.query<{ name: string; found: string | null }>(
      `SELECT name, to_regclass('public.' || name)::text AS found
       FROM unnest(ARRAY['users', 'products', 'product_variants', 'orders', 'stock_movements', 'reviews']) AS t(name)`,
    );
    expect(rows.filter((row) => row.found === null)).toEqual([]);
  });

  it('creates the index that allows one pending order per user', async () => {
    const { rowCount } = await pool.query(
      "SELECT 1 FROM pg_indexes WHERE indexname = 'orders_user_pending_uq'",
    );
    expect(rowCount).toBe(1);
  });

  it('can run again without error', async () => {
    await expect(applyMigrations(container.getConnectionUri())).resolves.toBeUndefined();
  });
});
