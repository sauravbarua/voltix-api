import { parseEnv } from '../../src/config/env.schema';
import { seedDemoData } from '../../src/database/seeds/seed-demo';
import { seedCatalogProducts } from '../../src/database/seeds/seed-products';
import { seedReference } from '../../src/database/seeds/seed-reference';
import { buildSeedUsers, seedUsers } from '../../src/database/seeds/seed-users';
import { stockMismatches } from '../helpers/inventory-db';
import { ratingMismatches } from '../helpers/review-fixtures';
import { connect } from '../helpers/test-db-client';
import { TEST_ENV } from '../helpers/test-env';
import { startTestDatabase } from '../helpers/test-database';

const env = parseEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:3000',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/voltix',
  ...TEST_ENV,
  DEMO_PASSWORD: 'demo-password',
});

describe('seedDemoData', () => {
  let database: Awaited<ReturnType<typeof startTestDatabase>>;
  let client: ReturnType<typeof connect>;

  const rows = async <T>(query: string): Promise<T[]> =>
    (await client.pool.query<T & object>(query)).rows;

  beforeAll(async () => {
    database = await startTestDatabase();
    client = connect(database.url);
    // The reference data and the catalog, as `pnpm db:seed` does before the demo data.
    const users = await buildSeedUsers(env);
    await client.db.transaction(async (tx) => {
      await seedReference(tx);
      await seedUsers(tx, users);
      await seedCatalogProducts(tx);
    });
  }, 120_000);
  afterAll(async () => {
    await client?.pool.end();
    await database?.stop();
  });

  it('creates 35 orders in every status and 40 reviews, and a second run adds nothing', async () => {
    const first = await seedDemoData(client.db, env);
    const second = await seedDemoData(client.db, env);

    expect(first).toEqual({ orders: 35, reviews: 40 });
    expect(second).toEqual({ orders: 0, reviews: 0 });
    expect(
      await rows<{ status: string; count: number }>(
        'select status::text as status, count(*)::int from orders group by 1 order by 1',
      ),
    ).toEqual([
      { status: 'CANCELLED', count: 5 },
      { status: 'DELIVERED', count: 15 },
      { status: 'EXPIRED', count: 5 },
      { status: 'PAID', count: 5 },
      { status: 'SHIPPED', count: 5 },
    ]);
  });

  it('keeps the stock ledger exact, and gives a cancelled or expired order its units back', async () => {
    expect(await stockMismatches(client.pool)).toEqual([]);
    const unreleased = await rows(`
      select o.id from orders o
      join stock_movements m on m.order_id = o.id
      where o.status in ('CANCELLED', 'EXPIRED')
      group by o.id having sum(m.delta) <> 0
    `);
    expect(unreleased).toEqual([]);
    const held = await rows(`
      select o.id from orders o join stock_movements m on m.order_id = o.id
      where o.status in ('PAID', 'SHIPPED', 'DELIVERED') group by o.id having sum(m.delta) < 0
    `);
    expect(held).toHaveLength(25);
  });

  it('writes orders that look like real ones: numbers, snapshots, totals and dates', async () => {
    const bad = await rows(`
      select o.id from orders o
      where o.number !~ '^VX-[0-9]{4}-[0-9]{6}$'
         or o.total_cents <> o.subtotal_cents + o.shipping_cents
         or o.total_cents <> (select sum(line_total_cents) from order_items where order_id = o.id) + o.shipping_cents
         or (o.status = 'DELIVERED' and (o.delivered_at is null or o.shipped_at is null or o.paid_at is null or o.carrier is null))
         or (o.status = 'SHIPPED' and (o.shipped_at is null or o.delivered_at is not null))
         or (o.status = 'PAID' and (o.paid_at is null or o.shipped_at is not null))
         or (o.status in ('CANCELLED', 'EXPIRED') and o.paid_at is not null)
    `);
    expect(bad).toEqual([]);
  });

  it('has reviews only from customers who paid for the product, one per product, two of them hidden', async () => {
    const withoutPurchase = await rows(`
      select r.id from reviews r
      where not exists (
        select 1 from order_items i join orders o on o.id = i.order_id
        where o.user_id = r.user_id and i.product_id = r.product_id and o.status in ('PAID', 'SHIPPED', 'DELIVERED')
      )
    `);
    const future = await rows('select id from reviews where created_at > now()');
    const [{ hidden }] = await rows<{ hidden: number }>(
      "select count(*)::int as hidden from reviews where status = 'HIDDEN'",
    );

    expect(withoutPurchase).toEqual([]);
    expect(future).toEqual([]);
    expect(hidden).toBe(2);
  });

  it('leaves the rating of every product equal to its published reviews', async () => {
    expect(await ratingMismatches(client.pool)).toEqual([]);
    const [{ rated }] = await rows<{ rated: number }>(
      'select count(*)::int as rated from products where rating_count > 0',
    );
    expect(rated).toBeGreaterThan(10);
  });
});
