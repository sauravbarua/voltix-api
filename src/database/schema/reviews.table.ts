import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns';
import { reviewStatus } from './enums';
import { products } from './products.table';
import { users } from './users.table';

export const reviews = pgTable(
  'reviews',
  {
    id,
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    title: varchar('title', { length: 100 }).notNull(),
    body: varchar('body', { length: 2000 }).notNull(),
    status: reviewStatus('status').notNull().default('PUBLISHED'),
    ...timestamps,
  },
  (t) => [
    unique('reviews_product_user_uq').on(t.productId, t.userId),
    index('reviews_user_idx').on(t.userId),
    check('reviews_rating_range', sql`${t.rating} between 1 and 5`),
  ],
);
