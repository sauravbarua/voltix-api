import { eq } from 'drizzle-orm';
import { productVariants, products, reviews } from '../../src/database/schema';
import { ReconciliationService } from '../../src/modules/reconciliation/reconciliation.service';
import { createUser, createVariant } from '../factories';
import { stockMismatches } from '../helpers/inventory-db';
import { ratingMismatches } from '../helpers/review-fixtures';
import { connect } from '../helpers/test-db-client';
import { startTestDatabase } from '../helpers/test-database';

describe('ReconciliationService', () => {
  let database: Awaited<ReturnType<typeof startTestDatabase>>;
  let client: ReturnType<typeof connect>;
  let service: ReconciliationService;

  beforeAll(async () => {
    database = await startTestDatabase();
    client = connect(database.url);
    service = new ReconciliationService(client.db);
  });
  afterAll(async () => {
    await client?.pool.end();
    await database?.stop();
  });

  const productRow = async (id: string) =>
    (await client.db.select().from(products).where(eq(products.id, id)))[0];

  it('reports nothing once a database is consistent', async () => {
    const variant = await createVariant(client.db, { stock: 4, priceCents: 2500 });

    // The factory inserts the variant without touching the product's price, so the first run repairs that.
    expect(await service.run()).toEqual({ pricesFixed: 1, ratingsFixed: 0, stockMismatches: 0 });
    expect((await productRow(variant.productId)).minPriceCents).toBe(2500);
    expect(await service.run()).toEqual({ pricesFixed: 0, ratingsFixed: 0, stockMismatches: 0 });
  });

  it('repairs a drifted price and a drifted rating, and leaves the product otherwise alone', async () => {
    const variant = await createVariant(client.db, { priceCents: 1900 });
    const author = await createUser(client.db);
    await client.db.insert(reviews).values({
      productId: variant.productId,
      userId: author.id,
      rating: 4,
      title: 'Bien',
      body: 'Très bien',
    });
    // Corrupt both denormalized columns the way a missed update would.
    await client.db
      .update(products)
      .set({
        minPriceCents: 5,
        maxCompareAtCents: 99_999,
        ratingCount: 7,
        ratingAverage: 1.5,
        rating5Count: 3,
      })
      .where(eq(products.id, variant.productId));

    const report = await service.run();

    expect(report.pricesFixed).toBeGreaterThanOrEqual(1);
    expect(report.ratingsFixed).toBeGreaterThanOrEqual(1);
    const fixed = await productRow(variant.productId);
    expect(fixed).toMatchObject({
      minPriceCents: 1900,
      maxCompareAtCents: null,
      ratingCount: 1,
      ratingAverage: 4,
      rating4Count: 1,
      rating5Count: 0,
    });
    expect(await ratingMismatches(client.pool)).toEqual([]);
  });

  it('is idempotent: a second run finds nothing left to fix', async () => {
    expect(await service.run()).toEqual({ pricesFixed: 0, ratingsFixed: 0, stockMismatches: 0 });
  });

  it('counts a stock mismatch but never edits stock', async () => {
    const variant = await createVariant(client.db, { stock: 6 });
    await client.db
      .update(productVariants)
      .set({ stockAvailable: 2 })
      .where(eq(productVariants.id, variant.id));

    const report = await service.run();

    expect(report.stockMismatches).toBe(1);
    const [after] = await client.db
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, variant.id));
    expect(after.stockAvailable).toBe(2);
    expect(await stockMismatches(client.pool)).toHaveLength(1);

    // Put the invariant back so the other tests of this file keep a clean database.
    await client.db
      .update(productVariants)
      .set({ stockAvailable: 6 })
      .where(eq(productVariants.id, variant.id));
  });

  it('treats an inactive variant as absent from the price', async () => {
    const productId = (await createVariant(client.db, { priceCents: 3000 })).productId;
    await createVariant(client.db, { productId, priceCents: 100, isActive: false });
    await client.db.update(products).set({ minPriceCents: 100 }).where(eq(products.id, productId));

    await service.run();

    expect((await productRow(productId)).minPriceCents).toBe(3000);
  });
});
