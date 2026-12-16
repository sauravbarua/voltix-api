import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { Database } from '../../src/database/database.type';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { startTestDatabase } from './test-database';

export interface InventoryTestDb {
  db: Database;
  pool: Pool;
  inventory: InventoryService;
  stop: () => Promise<void>;
}

// Larger than the number of parallel calls in any test, so a call never waits for a free connection.
const POOL_SIZE = 40;

/** A throwaway Postgres with the real migrations, and an InventoryService on a pool of its own. */
export async function startInventoryDb(): Promise<InventoryTestDb> {
  const database = await startTestDatabase();
  const pool = new Pool({ connectionString: database.url, max: POOL_SIZE });
  // `pool.end()` returns before every socket has closed. On a slow machine the container then stops
  // while a connection is still closing, and Postgres's "terminating connection" would surface as an
  // uncaught error that fails the whole run. Its queries still reject normally; only this event is ignored.
  pool.on('connect', (client) => client.on('error', () => undefined));
  const db: Database = drizzle({ client: pool });
  return {
    db,
    pool,
    inventory: new InventoryService(db),
    async stop() {
      await pool.end();
      await database.stop();
    },
  };
}

export interface StockMismatch {
  variant_id: string;
  stock_available: number;
  ledger: number;
}

/** Variants whose stock differs from the sum of their movements. The invariant says: none. */
export async function stockMismatches(pool: Pool): Promise<StockMismatch[]> {
  const { rows } = await pool.query<StockMismatch>(`
    select v.id as variant_id, v.stock_available, coalesce(sum(m.delta), 0)::int as ledger
    from product_variants v
    left join stock_movements m on m.variant_id = v.id
    group by v.id
    having v.stock_available <> coalesce(sum(m.delta), 0)
  `);
  return rows;
}
