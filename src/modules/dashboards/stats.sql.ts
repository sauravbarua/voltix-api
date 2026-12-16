import type { BuiltQuery } from '../../database/raw-query';
import { LOW_STOCK_THRESHOLD } from '../inventory/availability';
import type { StatsRange } from './stats.query';

export const TOP_LIMIT = 5;

// $1 and $2 are the first and last day. The period is Paris midnight to Paris midnight, so a day
// of 23 or 25 hours at a clock change still counts as one day.
const START = `($1::date)::timestamp at time zone 'Europe/Paris'`;
const END = `($2::date + 1)::timestamp at time zone 'Europe/Paris'`;
const PAID = `status in ('PAID', 'SHIPPED', 'DELIVERED')`;

const bounds = (range: StatsRange): unknown[] => [range.from, range.to];

/** One row per day, from generate_series, so a day without activity is a row of zeros. */
export function dailyQuery(range: StatsRange): BuiltQuery {
  return {
    text: `
      select to_char(d.day, 'YYYY-MM-DD') as date,
             coalesce(sales.revenue, 0)::bigint as "revenueCents",
             coalesce(sales.orders, 0)::int as orders,
             coalesce(signups.customers, 0)::int as "newCustomers"
      from (select ($1::date + n)::date as day from generate_series(0, $2::date - $1::date) as n) d
      left join (
        select (paid_at at time zone 'Europe/Paris')::date as day, sum(total_cents) as revenue, count(*) as orders
        from orders
        where ${PAID} and paid_at >= ${START} and paid_at < ${END}
        group by 1
      ) sales on sales.day = d.day
      left join (
        select (created_at at time zone 'Europe/Paris')::date as day, count(*) as customers
        from users
        where role = 'CUSTOMER' and created_at >= ${START} and created_at < ${END}
        group by 1
      ) signups on signups.day = d.day
      order by d.day`,
    params: bounds(range),
  };
}

/** Orders created in the period, one row per status (declared order), zero included. */
export function statusQuery(range: StatsRange): BuiltQuery {
  return {
    text: `
      select s.status::text as status, count(o.id)::int as count
      from unnest(enum_range(null::order_status)) as s(status)
      left join orders o on o.status = s.status and o.created_at >= ${START} and o.created_at < ${END}
      group by s.status
      order by s.status`,
    params: bounds(range),
  };
}

export type TopKind = 'products' | 'categories' | 'brands';

// `t` is the thing ranked. Categories and brands are the product's current ones.
const TOP_JOIN: Record<TopKind, string> = {
  products: 'join products t on t.id = i.product_id',
  categories: 'join products p on p.id = i.product_id join categories t on t.id = p.category_id',
  brands: 'join products p on p.id = i.product_id join brands t on t.id = p.brand_id',
};

/** The best sellers of the period among paid orders, by item revenue, then units, then name. */
export function topQuery(kind: TopKind, range: StatsRange): BuiltQuery {
  return {
    text: `
      select t.id, t.name, t.slug,
             sum(i.quantity)::bigint as units,
             sum(i.line_total_cents)::bigint as "revenueCents"
      from order_items i
      join orders o on o.id = i.order_id
      ${TOP_JOIN[kind]}
      where o.${PAID} and o.paid_at >= ${START} and o.paid_at < ${END}
      group by t.id
      order by "revenueCents" desc, units desc, t.name, t.id
      limit ${TOP_LIMIT}`,
    params: bounds(range),
  };
}

/** Two counts of the situation today. The low-stock rule is the one of `GET /admin/inventory?lowStock=true`. */
export function snapshotQuery(): BuiltQuery {
  return {
    text: `
      select
        (select count(*)::int
           from product_variants v join products p on p.id = v.product_id
          where v.is_active and p.status <> 'ARCHIVED' and v.stock_available <= $1) as "lowStockCount",
        (select count(*)::int from reviews where status = 'HIDDEN') as "hiddenReviewsCount"`,
    params: [LOW_STOCK_THRESHOLD],
  };
}
