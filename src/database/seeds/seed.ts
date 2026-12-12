import { drizzle } from 'drizzle-orm/node-postgres';
import { parseEnv } from '../../config/env.schema';
import { seedCatalogProducts } from './seed-products';
import { seedReference } from './seed-reference';

async function seed(): Promise<void> {
  const env = parseEnv(process.env);
  const db = drizzle(env.DATABASE_URL);
  try {
    const added = await db.transaction(async (tx) => {
      await seedReference(tx);
      // Production gets the reference data only.
      return env.NODE_ENV === 'production' ? 0 : seedCatalogProducts(tx);
    });
    console.log(`Seed done. New products: ${added}`);
  } finally {
    await db.$client.end();
  }
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
