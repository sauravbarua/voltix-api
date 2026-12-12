import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id } from './columns';
import { stockMovementType } from './enums';
import { orders } from './orders.table';
import { productVariants } from './product-variants.table';
import { users } from './users.table';

export const stockMovements = pgTable(
  'stock_movements',
  {
    id,
    variantId: uuid('variant_id')
      .notNull()
      .references(() => productVariants.id, { onDelete: 'restrict' }),
    delta: integer('delta').notNull(),
    type: stockMovementType('type').notNull(),
    reason: text('reason'),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'restrict' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt,
  },
  (t) => [
    // History per variant and the stock invariant sum.
    index('stock_movements_variant_idx').on(t.variantId, t.createdAt),
    // release() reads the reservations of one order.
    index('stock_movements_order_idx').on(t.orderId),
    check('stock_movements_delta_not_zero', sql`${t.delta} <> 0`),
  ],
);
