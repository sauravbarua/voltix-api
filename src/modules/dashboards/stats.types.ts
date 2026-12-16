import type { orderStatus } from '../../database/schema';

export type OrderStatus = (typeof orderStatus.enumValues)[number];

export interface StatsDay {
  /** A calendar day in Europe/Paris, `YYYY-MM-DD`. */
  date: string;
  /** What customers paid (shipping included) for orders paid that day. */
  revenueCents: number;
  /** Orders paid that day. */
  orders: number;
  newCustomers: number;
}

/** A product, category or brand, ranked by what its items brought in over the period. */
export interface TopEntry {
  id: string;
  name: string;
  slug: string;
  units: number;
  /** The item lines only: no shipping. */
  revenueCents: number;
}

export interface AdminStats {
  from: string;
  to: string;
  totals: { revenueCents: number; orders: number; newCustomers: number };
  /** One entry per day from `from` to `to`, days without activity included. */
  days: StatsDay[];
  /** Orders created in the period, every status present. */
  ordersByStatus: Record<OrderStatus, number>;
  topProducts: TopEntry[];
  topCategories: TopEntry[];
  topBrands: TopEntry[];
  /** Variants on sale at or under the low-stock threshold, today (not tied to the period). */
  lowStockCount: number;
  /** Reviews hidden by an admin, today (not tied to the period). */
  hiddenReviewsCount: number;
}
