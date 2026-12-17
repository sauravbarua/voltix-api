import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { parseEnv } from '../../config/env.schema';
import type { Database } from '../database.type';
import { seedDemoData } from './seed-demo';
import { shouldSeedCatalog } from './seed-options';
import { seedCatalogProducts } from './seed-products';
import { seedReference } from './seed-reference';
import { buildSeedUsers, seedUsers } from './seed-users';

async function seed(): Promise<void> {
  const env = parseEnv(process.env);
  const db = drizzle(env.DATABASE_URL);
  try {
    const rows = await buildSeedUsers(env);
    const added = await db.transaction(async (tx) => {
      await seedReference(tx);
      const newUsers = await seedUsers(tx, rows);
      // Production gets the reference data and the users only, unless `--with-catalog` is passed.
      const newProducts = shouldSeedCatalog(env.NODE_ENV, process.argv)
        ? await seedCatalogProducts(tx)
        : 0;
      return { newUsers, newProducts };
    });
    console.log(`Seed done. New users: ${added.newUsers}. New products: ${added.newProducts}`);
    if (env.DEMO_PASSWORD) {
      // The demo data goes through the project's own services, which expect the typed database.
      const pool = new Pool({ connectionString: env.DATABASE_URL });
      try {
        const typed: Database = drizzle({ client: pool });
        const demo = await seedDemoData(typed, env);
        console.log(`Demo data done. New orders: ${demo.orders}. New reviews: ${demo.reviews}`);
      } finally {
        await pool.end();
      }
    }
  } finally {
    await db.$client.end();
  }
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
