import { drizzle } from 'drizzle-orm/node-postgres';
import { parseEnv } from '../../config/env.schema';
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
      // Production gets the reference data and the users only.
      const newProducts = env.NODE_ENV === 'production' ? 0 : await seedCatalogProducts(tx);
      return { newUsers, newProducts };
    });
    console.log(`Seed done. New users: ${added.newUsers}. New products: ${added.newProducts}`);
  } finally {
    await db.$client.end();
  }
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
