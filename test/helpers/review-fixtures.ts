import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import type { Database } from '../../src/database/database.type';
import { orderItems, products } from '../../src/database/schema';
import { createOrder, createVariant, type OrderRow } from '../factories';

export interface ReviewableProduct {
  id: string;
  slug: string;
  variantId: string;
}

/** A product on sale with one variant, as the public pages need it. */
export async function createReviewableProduct(db: Database): Promise<ReviewableProduct> {
  const variant = await createVariant(db);
  const [product] = await db
    .select({ slug: products.slug })
    .from(products)
    .where(eq(products.id, variant.productId));
  return { id: variant.productId, slug: product.slug, variantId: variant.id };
}

/** An order of this customer, in this status, that contains the product. */
export async function buyProduct(
  db: Database,
  userId: string,
  product: ReviewableProduct,
  status: OrderRow['status'] = 'DELIVERED',
): Promise<OrderRow> {
  const order = await createOrder(db, { userId, status });
  await db.insert(orderItems).values({
    orderId: order.id,
    variantId: product.variantId,
    productId: product.id,
    productName: 'Produit',
    productSlug: product.slug,
    variantLabel: '',
    sku: 'SKU',
    unitPriceCents: 1000,
    quantity: 1,
    lineTotalCents: 1000,
  });
  return order;
}

export interface RatingMismatch {
  product_id: string;
  stored_count: number;
  real_count: number;
  stored_average: number | null;
  real_average: number | null;
}

/** Products whose rating columns differ from their PUBLISHED reviews. The invariant says: none. */
export async function ratingMismatches(pool: Pool): Promise<RatingMismatch[]> {
  const { rows } = await pool.query<RatingMismatch>(`
    select p.id as product_id,
           p.rating_count as stored_count, coalesce(r.total, 0)::int as real_count,
           p.rating_average as stored_average, round(r.points::numeric / nullif(r.total, 0), 2)::float8 as real_average
    from products p
    left join (
      select product_id, count(*) as total, sum(rating) as points,
             count(*) filter (where rating = 1) as r1, count(*) filter (where rating = 2) as r2,
             count(*) filter (where rating = 3) as r3, count(*) filter (where rating = 4) as r4,
             count(*) filter (where rating = 5) as r5
      from reviews where status = 'PUBLISHED' group by product_id
    ) r on r.product_id = p.id
    where p.rating_count <> coalesce(r.total, 0)
       or p.rating_average is distinct from round(r.points::numeric / nullif(r.total, 0), 2)::float8
       or p.rating_1_count <> coalesce(r.r1, 0) or p.rating_2_count <> coalesce(r.r2, 0)
       or p.rating_3_count <> coalesce(r.r3, 0) or p.rating_4_count <> coalesce(r.r4, 0)
       or p.rating_5_count <> coalesce(r.r5, 0)
  `);
  return rows;
}
