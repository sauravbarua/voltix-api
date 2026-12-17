import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

// `src/database` and `dist/database` are at the same depth, so this one path works when running
// from the sources (tests), from `dist` in the repository, and in the image, which copies the folder.
const MIGRATIONS_FOLDER = join(__dirname, '..', '..', 'src', 'database', 'migrations');

/** Applies the migrations that are not applied yet. Safe to run again. */
export async function applyMigrations(databaseUrl: string): Promise<void> {
  const db = drizzle(databaseUrl);
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await db.$client.end();
  }
}
