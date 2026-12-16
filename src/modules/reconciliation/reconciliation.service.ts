import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '../../database/database.type';
import { rawQuery } from '../../database/raw-query';
import type { Transaction } from '../../database/transaction.type';
import { refreshPricing } from '../admin-catalog/product-pricing';
import { lockProduct, recomputeRating } from '../reviews/rating-aggregate';

interface ProductIdRow {
  id: string;
}

interface StockMismatchRow {
  variant_id: string;
  stock_available: number;
  ledger: number;
}

export interface ReconciliationReport {
  pricesFixed: number;
  ratingsFixed: number;
  stockMismatches: number;
}

// Each query lists the products whose stored columns differ from what their rows say. The rating
// average uses the same rounding as `recomputeRating`, so a correct row is never listed.
const PRICE_MISMATCHES = `
  select p.id
  from products p
  where p.min_price_cents <> coalesce((select min(v.price_cents) from product_variants v where v.product_id = p.id and v.is_active), 0)
     or p.max_compare_at_cents is distinct from (select max(v.compare_at_price_cents) from product_variants v where v.product_id = p.id and v.is_active)
`;

const RATING_MISMATCHES = `
  select p.id
  from products p
  left join (
    select product_id,
           count(*) as total,
           sum(rating) as points,
           count(*) filter (where rating = 1) as r1,
           count(*) filter (where rating = 2) as r2,
           count(*) filter (where rating = 3) as r3,
           count(*) filter (where rating = 4) as r4,
           count(*) filter (where rating = 5) as r5
    from reviews
    where status = 'PUBLISHED'
    group by product_id
  ) r on r.product_id = p.id
  where p.rating_count <> coalesce(r.total, 0)
     or p.rating_average is distinct from round(r.points::numeric / nullif(r.total, 0), 2)::float8
     or p.rating_1_count <> coalesce(r.r1, 0)
     or p.rating_2_count <> coalesce(r.r2, 0)
     or p.rating_3_count <> coalesce(r.r3, 0)
     or p.rating_4_count <> coalesce(r.r4, 0)
     or p.rating_5_count <> coalesce(r.r5, 0)
`;

const STOCK_MISMATCHES = `
  select v.id as variant_id, v.stock_available, coalesce(sum(m.delta), 0)::int as ledger
  from product_variants v
  left join stock_movements m on m.variant_id = v.id
  group by v.id
  having v.stock_available <> coalesce(sum(m.delta), 0)
`;

/**
 * The nightly check of the denormalized columns. The price and rating columns are derived data, so
 * a mismatch is repaired from the rows that define them. Stock is the opposite: the ledger and
 * `stock_available` both record real events, so which one is wrong is a human decision. A stock
 * mismatch is only logged, and never edited.
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(@InjectDrizzle() private readonly db: Database) {}

  async run(): Promise<ReconciliationReport> {
    const pricesFixed = await this.repair('price', PRICE_MISMATCHES, refreshPricing);
    const ratingsFixed = await this.repair('rating', RATING_MISMATCHES, recomputeRating);

    const stock = await rawQuery<StockMismatchRow>(this.db, { text: STOCK_MISMATCHES, params: [] });
    for (const row of stock) {
      this.logger.error(
        `Stock mismatch on variant ${row.variant_id}: stock_available=${row.stock_available}, ledger=${row.ledger}. Not fixed: check the movements.`,
      );
    }

    return { pricesFixed, ratingsFixed, stockMismatches: stock.length };
  }

  /** Repairs each listed product in a transaction that holds the product lock, like a real change. */
  private async repair(
    what: string,
    query: string,
    fix: (tx: Transaction, productId: string) => Promise<void>,
  ): Promise<number> {
    const mismatched = await rawQuery<ProductIdRow>(this.db, { text: query, params: [] });
    for (const { id } of mismatched) {
      this.logger.warn(`Product ${id} had a wrong ${what} column; recomputing it`);
      await this.db.transaction(async (tx) => {
        // A product deleted since the list was read is simply gone.
        if (await lockProduct(tx, id)) await fix(tx, id);
      });
    }
    return mismatched.length;
  }
}
