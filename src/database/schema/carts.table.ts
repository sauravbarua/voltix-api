import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, instant, timestamps } from './columns';
import { users } from './users.table';

export const carts = pgTable(
  'carts',
  {
    id,
    userId: uuid('user_id')
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    guestTokenHash: text('guest_token_hash').unique(),
    expiresAt: instant('expires_at'),
    ...timestamps,
  },
  (t) => [
    // Housekeeping deletes expired guest carts.
    index('carts_expiry_idx').on(t.expiresAt),
    check('carts_one_owner', sql`num_nonnulls(${t.userId}, ${t.guestTokenHash}) = 1`),
  ],
);
