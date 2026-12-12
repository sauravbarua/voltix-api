import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns';
import { products } from './products.table';

export const productVariants = pgTable(
  'product_variants',
  {
    id,
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    sku: text('sku').notNull().unique(),
    ean: text('ean').unique(),
    priceCents: integer('price_cents').notNull(),
    compareAtPriceCents: integer('compare_at_price_cents'),
    stockAvailable: integer('stock_available').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    position: integer('position').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index('product_variants_product_idx').on(t.productId),
    check('product_variants_stock_not_negative', sql`${t.stockAvailable} >= 0`),
    check('product_variants_price_positive', sql`${t.priceCents} > 0`),
    check(
      'product_variants_compare_above_price',
      sql`${t.compareAtPriceCents} is null or ${t.compareAtPriceCents} > ${t.priceCents}`,
    ),
  ],
);
