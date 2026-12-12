import { execSync } from 'node:child_process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { seedCatalogProducts } from '../../src/database/seeds/seed-products';
import { seedReference } from '../../src/database/seeds/seed-reference';

export interface TestDatabase {
  url: string;
  stop: () => Promise<void>;
}

/** A throwaway Postgres with the real migrations applied and the catalog seed loaded. */
export async function startTestDatabase(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer('postgres:18-alpine').start();
  const url = container.getConnectionUri();

  // The same command developers run, so the shipped migrations are what gets tested.
  execSync('pnpm exec drizzle-kit migrate', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });

  const db = drizzle(url);
  try {
    await db.transaction(async (tx) => {
      await seedReference(tx);
      await seedCatalogProducts(tx);
    });
  } finally {
    await db.$client.end();
  }

  return {
    url,
    stop: async () => {
      await container.stop();
    },
  };
}
