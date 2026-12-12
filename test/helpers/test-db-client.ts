import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { Database } from '../../src/database/database.type';

/** A Drizzle client and its pool for a test database. Close with `await pool.end()`. */
export function connect(url: string): { db: Database; pool: Pool } {
  const pool = new Pool({ connectionString: url });
  return { db: drizzle({ client: pool }), pool };
}
