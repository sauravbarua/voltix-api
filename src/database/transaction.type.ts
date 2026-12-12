import type { Database } from './database.type';

/** The `tx` handed to the callback of `db.transaction(...)`. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
