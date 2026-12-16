import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { Database } from '../../src/database/database.type';

/** A Drizzle client and its pool for a test database. Close with `await pool.end()`. */
export function connect(url: string): { db: Database; pool: Pool } {
  const pool = new Pool({ connectionString: url });
  // The container may stop while idle connections are closing; without a listener the pool's `error` event is thrown.
  pool.on('error', () => undefined);
  return { db: drizzle({ client: pool }), pool };
}
