import { sql } from 'drizzle-orm';
import { check, integer, pgTable, unique, uuid } from 'drizzle-orm/pg-core';
import { carts } from './carts.table';
import { id, timestamps } from './columns';
import { productVariants } from './product-variants.table';

export const cartItems = pgTable(
  'cart_items',
  {
    id,
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    priceAtAddCents: integer('price_at_add_cents').notNull(),
    ...timestamps,
  },
  (t) => [
    unique('cart_items_cart_variant_uq').on(t.cartId, t.variantId),
    check('cart_items_quantity_range', sql`${t.quantity} between 1 and 10`),
  ],
);
