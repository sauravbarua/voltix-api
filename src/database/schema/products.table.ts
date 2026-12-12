import { sql } from 'drizzle-orm';
import { check, doublePrecision, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { brands } from './brands.table';
import { categories } from './categories.table';
import { id, instant, timestamps } from './columns';
import { productStatus } from './enums';

export const products = pgTable(
  'products',
  {
    id,
    brandId: uuid('brand_id')
      .notNull()
      .references(() => brands.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    shortDescription: text('short_description').notNull(),
    description: text('description').notNull(),
    status: productStatus('status').notNull().default('DRAFT'),
    minPriceCents: integer('min_price_cents').notNull().default(0),
    maxCompareAtCents: integer('max_compare_at_cents'),
    ratingAverage: doublePrecision('rating_average'),
    ratingCount: integer('rating_count').notNull().default(0),
    rating1Count: integer('rating_1_count').notNull().default(0),
    rating2Count: integer('rating_2_count').notNull().default(0),
    rating3Count: integer('rating_3_count').notNull().default(0),
    rating4Count: integer('rating_4_count').notNull().default(0),
    rating5Count: integer('rating_5_count').notNull().default(0),
    searchText: text('search_text').notNull(),
    publishedAt: instant('published_at'),
    ...timestamps,
  },
  (t) => [
    // Brand filter and category listing.
    index('products_brand_idx').on(t.brandId),
    index('products_category_status_idx').on(t.categoryId, t.status),
    // One per listing sort; id is the stable tie-break.
    index('products_status_price_idx').on(t.status, t.minPriceCents, t.id),
    index('products_status_rating_idx').on(t.status, t.ratingAverage.desc().nullsLast(), t.id),
    index('products_status_published_idx').on(t.status, t.publishedAt.desc(), t.id),
    check('products_min_price_positive', sql`${t.minPriceCents} >= 0`),
  ],
);
