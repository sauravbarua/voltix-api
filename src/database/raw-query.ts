import type { Database } from './database.type';

export interface BuiltQuery {
  text: string;
  params: unknown[];
}

interface RawClient {
  query<T>(text: string, values: unknown[]): Promise<{ rows: T[] }>;
}

/** Runs hand-written SQL through the node-postgres client behind Drizzle. */
export async function rawQuery<T>(db: Database, query: BuiltQuery): Promise<T[]> {
  // Drizzle's node-postgres driver sets `$client` at runtime; the Database type does not declare it.
  const { $client: client } = db as unknown as { $client: RawClient };
  const result = await client.query<T>(query.text, query.params);
  return result.rows;
}
