import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '../../database/database.type';
import { rawQuery } from '../../database/raw-query';
import type { StatsRange } from './stats.query';
import { dailyQuery, snapshotQuery, statusQuery, topQuery, type TopKind } from './stats.sql';
import type { AdminStats, OrderStatus, StatsDay, TopEntry } from './stats.types';

// node-postgres returns bigint sums as strings. Money and counts here stay far under 2^53.
interface DayRow extends Omit<StatsDay, 'revenueCents'> {
  revenueCents: string;
}
interface TopRow extends Omit<TopEntry, 'units' | 'revenueCents'> {
  units: string;
  revenueCents: string;
}

const toTop = (row: TopRow): TopEntry => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  units: Number(row.units),
  revenueCents: Number(row.revenueCents),
});

@Injectable()
export class StatsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async get(range: StatsRange): Promise<AdminStats> {
    const top = (kind: TopKind) => rawQuery<TopRow>(this.db, topQuery(kind, range));
    const [dayRows, statusRows, products, categories, brands, [snapshot]] = await Promise.all([
      rawQuery<DayRow>(this.db, dailyQuery(range)),
      rawQuery<{ status: OrderStatus; count: number }>(this.db, statusQuery(range)),
      top('products'),
      top('categories'),
      top('brands'),
      rawQuery<{ lowStockCount: number; hiddenReviewsCount: number }>(this.db, snapshotQuery()),
    ]);

    const days = dayRows.map((row) => ({ ...row, revenueCents: Number(row.revenueCents) }));
    return {
      from: range.from,
      to: range.to,
      totals: {
        revenueCents: days.reduce((sum, day) => sum + day.revenueCents, 0),
        orders: days.reduce((sum, day) => sum + day.orders, 0),
        newCustomers: days.reduce((sum, day) => sum + day.newCustomers, 0),
      },
      days,
      // The query returns every status, so the record is complete.
      ordersByStatus: Object.fromEntries(
        statusRows.map((row) => [row.status, row.count]),
      ) as Record<OrderStatus, number>,
      topProducts: products.map(toTop),
      topCategories: categories.map(toTop),
      topBrands: brands.map(toTop),
      lowStockCount: snapshot.lowStockCount,
      hiddenReviewsCount: snapshot.hiddenReviewsCount,
    };
  }
}
