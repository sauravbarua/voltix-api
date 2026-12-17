import { parseEnv } from '../config/env.schema';
import { applyMigrations } from './apply-migrations';

async function run(): Promise<void> {
  const env = parseEnv(process.env);
  await applyMigrations(env.DATABASE_URL);
  console.log('Migrations applied.');
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
