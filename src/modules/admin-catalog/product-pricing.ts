import { sql } from 'drizzle-orm';
import type { Transaction } from '../../database/transaction.type';

/**
 * `min_price_cents` and `max_compare_at_cents` are what listings sort and show, so they follow the
 * active variants. Call it in the transaction of every variant change.
 */
export async function refreshPricing(tx: Transaction, productId: string): Promise<void> {
  await tx.execute(sql`
    update products set
      min_price_cents = coalesce((select min(price_cents) from product_variants where product_id = ${productId}::uuid and is_active), 0),
      max_compare_at_cents = (select max(compare_at_price_cents) from product_variants where product_id = ${productId}::uuid and is_active),
      updated_at = now()
    where id = ${productId}::uuid
  `);
}
