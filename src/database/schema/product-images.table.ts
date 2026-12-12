import { index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns';
import { productVariants } from './product-variants.table';
import { products } from './products.table';

export const productImages = pgTable(
  'product_images',
  {
    id,
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    publicId: text('public_id').notNull(),
    alt: text('alt').notNull(),
    position: integer('position').notNull().default(0),
    ...timestamps,
  },
  (t) => [index('product_images_product_idx').on(t.productId, t.position)],
);
