import { eq, sql } from 'drizzle-orm';
import { products } from '../../database/schema';
import type { Transaction } from '../../database/transaction.type';

/**
 * Locks the product row. Every review change takes this lock first, so two changes on one product
 * line up and each recomputes from the rows the other has already committed. Returns false when
 * the product does not exist.
 */
export async function lockProduct(tx: Transaction, productId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: products.id })
    .from(products)
    .where(eq(products.id, productId))
    .for('update');
  return rows.length > 0;
}

/**
 * Rebuilds the product's rating columns from its PUBLISHED reviews (a HIDDEN review is not
 * counted). Recomputing instead of adding one review's delta cannot drift. Call it in the
 * transaction of the review change, after `lockProduct`.
 */
export async function recomputeRating(tx: Transaction, productId: string): Promise<void> {
  await tx.execute(sql`
    update products set
      rating_count = s.total,
      rating_1_count = s.r1,
      rating_2_count = s.r2,
      rating_3_count = s.r3,
      rating_4_count = s.r4,
      rating_5_count = s.r5,
      rating_average = case when s.total = 0 then null else round(s.points::numeric / s.total, 2)::float8 end
    from (
      select
        count(*)::int as total,
        coalesce(sum(rating), 0)::int as points,
        (count(*) filter (where rating = 1))::int as r1,
        (count(*) filter (where rating = 2))::int as r2,
        (count(*) filter (where rating = 3))::int as r3,
        (count(*) filter (where rating = 4))::int as r4,
        (count(*) filter (where rating = 5))::int as r5
      from reviews
      where product_id = ${productId}::uuid and status = 'PUBLISHED'
    ) s
    where products.id = ${productId}::uuid
  `);
}
