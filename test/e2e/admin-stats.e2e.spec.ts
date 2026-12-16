import { eq } from 'drizzle-orm';
import request from 'supertest';
import {
  brands,
  categories,
  orderItems,
  orders,
  products,
  reviews,
  users,
} from '../../src/database/schema';
import { parisToday, shiftDay } from '../../src/modules/dashboards/stats.query';
import type { AdminStats } from '../../src/modules/dashboards/stats.types';
import { createOrder, createUser, createVariant, type OrderRow } from '../factories';
import { unique } from '../factories/unique';
import { authHeaders } from '../helpers/auth';
import { createReviewableProduct, type ReviewableProduct } from '../helpers/review-fixtures';
import { withoutThrottling } from '../helpers/no-throttle';
import { startTestApp, type TestApp } from '../helpers/test-app';

type Headers = { Authorization: string };

describe('GET /admin/stats', () => {
  let testApp: TestApp;
  let admin: Headers;
  const get = (query = '', headers: Headers = admin) =>
    request(testApp.app.getHttpServer()).get(`/api/v1/admin/stats${query}`).set(headers);
  const stats = async (query = '') => (await get(query).expect(200)).body as AdminStats;

  /** An order with one line of this product, created and (when it is a paid status) paid at this instant. */
  async function sale(
    product: ReviewableProduct,
    options: {
      at: string;
      status?: OrderRow['status'];
      quantity?: number;
      unitCents?: number;
      shippingCents?: number;
    },
  ) {
    const { at, status = 'PAID', quantity = 1, unitCents = 1000, shippingCents = 0 } = options;
    const lineCents = quantity * unitCents;
    const order = await createOrder(testApp.db, { status });
    await testApp.db
      .update(orders)
      .set({
        subtotalCents: lineCents,
        shippingCents,
        totalCents: lineCents + shippingCents,
        createdAt: new Date(at),
        paidAt: ['PAID', 'SHIPPED', 'DELIVERED'].includes(status) ? new Date(at) : null,
      })
      .where(eq(orders.id, order.id));
    await testApp.db.insert(orderItems).values({
      orderId: order.id,
      variantId: product.variantId,
      productId: product.id,
      productName: 'Produit',
      productSlug: product.slug,
      variantLabel: '',
      sku: 'SKU',
      unitPriceCents: unitCents,
      quantity,
      lineTotalCents: lineCents,
    });
  }

  /** Another product of the same brand and category. */
  async function siblingOf(product: ReviewableProduct): Promise<ReviewableProduct> {
    const [source] = await testApp.db
      .select({ brandId: products.brandId, categoryId: products.categoryId })
      .from(products)
      .where(eq(products.id, product.id));
    const name = unique('Product');
    const [created] = await testApp.db
      .insert(products)
      .values({
        ...source,
        name,
        slug: name.toLowerCase(),
        shortDescription: 'Factory product',
        description: 'Factory product',
        status: 'ACTIVE',
        searchText: name,
        publishedAt: new Date(),
      })
      .returning({ id: products.id, slug: products.slug });
    const variant = await createVariant(testApp.db, { productId: created.id });
    return { id: created.id, slug: created.slug, variantId: variant.id };
  }

  /** The id, name and slug a ranking shows for a product, its category and its brand. */
  async function identify(product: ReviewableProduct) {
    const [row] = await testApp.db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        categoryId: products.categoryId,
        brandId: products.brandId,
      })
      .from(products)
      .where(eq(products.id, product.id));
    const [category] = await testApp.db
      .select({ id: categories.id, name: categories.name, slug: categories.slug })
      .from(categories)
      .where(eq(categories.id, row.categoryId));
    const [brand] = await testApp.db
      .select({ id: brands.id, name: brands.name, slug: brands.slug })
      .from(brands)
      .where(eq(brands.id, row.brandId));
    return { product: { id: row.id, name: row.name, slug: row.slug }, category, brand };
  }

  const signUpAt = async (at: string, role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') => {
    const user = await createUser(testApp.db, { role });
    await testApp.db
      .update(users)
      .set({ createdAt: new Date(at) })
      .where(eq(users.id, user.id));
    return user;
  };

  beforeAll(async () => {
    testApp = await startTestApp(withoutThrottling);
    admin = await authHeaders(await createUser(testApp.db, { role: 'ADMIN' }));
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('access and parameters', () => {
    it('needs an admin', async () => {
      await request(testApp.app.getHttpServer()).get('/api/v1/admin/stats').expect(401);
      await get('', await authHeaders(await createUser(testApp.db))).expect(403);
      await get().expect(200);
    });

    it('covers the last 30 days ending today in Paris when no period is given', async () => {
      const body = await stats();
      const today = parisToday();

      expect(body.to).toBe(today);
      expect(body.from).toBe(shiftDay(today, -29));
      expect(body.days).toHaveLength(30);
      expect(body.days[0].date).toBe(body.from);
      expect(body.days[29].date).toBe(today);
    });

    it.each([
      ['a start after the end', 'from=2026-03-02&to=2026-03-01'],
      ['a day that does not exist', 'from=2026-02-30&to=2026-03-01'],
      ['a day in the wrong format', 'from=01/03/2026&to=2026-03-02'],
      ['a period of 367 days', 'from=2024-12-31&to=2026-01-01'],
    ])('refuses %s with 400', async (_name, query) => {
      const response = await get(`?${query}`).expect(400);

      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('accepts a period of 366 days and a single day', async () => {
      expect((await stats('?from=2025-01-01&to=2026-01-01')).days).toHaveLength(366);
      expect((await stats('?from=2026-01-05&to=2026-01-05')).days).toHaveLength(1);
    });
  });

  describe('a period without activity', () => {
    it('is all zeros: every day, every status, no ranking', async () => {
      const body = await stats('?from=2026-01-01&to=2026-01-03');

      expect(body.days).toEqual([
        { date: '2026-01-01', revenueCents: 0, orders: 0, newCustomers: 0 },
        { date: '2026-01-02', revenueCents: 0, orders: 0, newCustomers: 0 },
        { date: '2026-01-03', revenueCents: 0, orders: 0, newCustomers: 0 },
      ]);
      expect(body.totals).toEqual({ revenueCents: 0, orders: 0, newCustomers: 0 });
      expect(body.ordersByStatus).toEqual({
        PENDING_PAYMENT: 0,
        PAID: 0,
        SHIPPED: 0,
        DELIVERED: 0,
        CANCELLED: 0,
        EXPIRED: 0,
      });
      expect([body.topProducts, body.topCategories, body.topBrands]).toEqual([[], [], []]);
    });
  });

  // 27 to 31 March 2026 holds the clock change of the night of the 28th to the 29th: the 29th has
  // 23 hours, Paris is UTC+1 before it and UTC+2 after.
  describe('a period with activity', () => {
    const period = '?from=2026-03-27&to=2026-03-31';
    let first: ReviewableProduct;
    let second: ReviewableProduct;
    let other: ReviewableProduct;

    beforeAll(async () => {
      first = await createReviewableProduct(testApp.db);
      second = await siblingOf(first);
      other = await createReviewableProduct(testApp.db);

      // Paid: 00:30 on the 29th (still the 28th in UTC), 23:59 on the 29th, 00:00 on the 30th, the 31st.
      await sale(first, { at: '2026-03-28T23:30:00Z', quantity: 2, unitCents: 10_000 });
      await sale(first, {
        at: '2026-03-29T21:59:00Z',
        status: 'SHIPPED',
        unitCents: 5000,
        shippingCents: 490,
      });
      await sale(second, {
        at: '2026-03-29T22:00:00Z',
        status: 'DELIVERED',
        quantity: 3,
        unitCents: 2000,
      });
      await sale(other, { at: '2026-03-31T10:00:00Z', unitCents: 30_000 });
      // One minute before the first day and the very instant after the last: outside.
      await sale(other, { at: '2026-03-26T22:59:00Z', unitCents: 1000 });
      await sale(first, { at: '2026-03-31T22:00:00Z', unitCents: 1000 });
      // Not paid: they count by status, never as revenue or as a best seller.
      await sale(first, { at: '2026-03-30T10:00:00Z', status: 'CANCELLED', quantity: 5 });
      await sale(second, { at: '2026-03-30T11:00:00Z', status: 'PENDING_PAYMENT' });
      await sale(second, { at: '2026-03-28T10:00:00Z', status: 'EXPIRED' });

      await signUpAt('2026-03-28T23:30:00Z');
      await signUpAt('2026-03-29T21:59:00Z');
      await signUpAt('2026-03-29T22:00:00Z');
      await signUpAt('2026-03-31T21:59:00Z');
      await signUpAt('2026-03-26T22:59:00Z');
      await signUpAt('2026-03-31T22:00:00Z');
      await signUpAt('2026-03-30T12:00:00Z', 'ADMIN');
    });

    it('counts revenue and paid orders on the Paris day, with a row for every day', async () => {
      const body = await stats(period);

      expect(body.from).toBe('2026-03-27');
      expect(body.to).toBe('2026-03-31');
      expect(body.days).toEqual([
        { date: '2026-03-27', revenueCents: 0, orders: 0, newCustomers: 0 },
        { date: '2026-03-28', revenueCents: 0, orders: 0, newCustomers: 0 },
        { date: '2026-03-29', revenueCents: 20_000 + 5490, orders: 2, newCustomers: 2 },
        { date: '2026-03-30', revenueCents: 6000, orders: 1, newCustomers: 1 },
        { date: '2026-03-31', revenueCents: 30_000, orders: 1, newCustomers: 1 },
      ]);
      expect(body.totals).toEqual({ revenueCents: 61_490, orders: 4, newCustomers: 4 });
    });

    it('counts the orders created in the period by status, every status present', async () => {
      const body = await stats(period);

      expect(body.ordersByStatus).toEqual({
        PENDING_PAYMENT: 1,
        PAID: 2,
        SHIPPED: 1,
        DELIVERED: 1,
        CANCELLED: 1,
        EXPIRED: 1,
      });
    });

    it('ranks products, categories and brands by item revenue over paid orders only', async () => {
      const [a, b, c] = await Promise.all([identify(first), identify(second), identify(other)]);

      const body = await stats(period);

      // Item lines only: the 490 of shipping is not a product's revenue.
      expect(body.topProducts).toEqual([
        { ...c.product, units: 1, revenueCents: 30_000 },
        { ...a.product, units: 3, revenueCents: 25_000 },
        { ...b.product, units: 3, revenueCents: 6000 },
      ]);
      // The two sibling products share a category and a brand: 31 000 against 30 000.
      expect(body.topCategories).toEqual([
        { ...a.category, units: 6, revenueCents: 31_000 },
        { ...c.category, units: 1, revenueCents: 30_000 },
      ]);
      expect(body.topBrands).toEqual([
        { ...a.brand, units: 6, revenueCents: 31_000 },
        { ...c.brand, units: 1, revenueCents: 30_000 },
      ]);
    });

    it('changes with the period: the same data, a narrower window', async () => {
      const body = await stats('?from=2026-03-30&to=2026-03-30');

      expect(body.totals).toEqual({ revenueCents: 6000, orders: 1, newCustomers: 1 });
      expect(body.topProducts.map((item) => item.revenueCents)).toEqual([6000]);
    });
  });

  describe('the ranking', () => {
    const period = '?from=2026-06-01&to=2026-06-03';

    it('keeps the five best, then breaks equal revenue and units by name', async () => {
      const first = await createReviewableProduct(testApp.db);
      const products7 = [
        first,
        ...(await Promise.all(Array.from({ length: 6 }, () => siblingOf(first)))),
      ];
      for (const [index, product] of products7.entries()) {
        await sale(product, { at: '2026-06-02T10:00:00Z', unitCents: (index + 1) * 1000 });
      }
      const tieA = await siblingOf(first);
      const tieB = await siblingOf(first);
      await testApp.db.update(products).set({ name: 'Beta tie' }).where(eq(products.id, tieB.id));
      await testApp.db.update(products).set({ name: 'Alpha tie' }).where(eq(products.id, tieA.id));
      await sale(tieB, { at: '2026-06-02T10:00:00Z', unitCents: 4500 });
      await sale(tieA, { at: '2026-06-02T10:00:00Z', unitCents: 4500 });

      const body = await stats(period);

      expect(body.topProducts.map((item) => item.revenueCents)).toEqual([
        7000, 6000, 5000, 4500, 4500,
      ]);
      expect(body.topProducts.slice(3).map((item) => item.name)).toEqual(['Alpha tie', 'Beta tie']);
    });
  });

  describe('the situation today', () => {
    it('counts the variants on sale at or under 5 units, and nothing else', async () => {
      const before = (await stats()).lowStockCount;

      // A new product starts with one variant of 10 units: not low.
      const product = await createReviewableProduct(testApp.db);
      await createVariant(testApp.db, { productId: product.id, stock: 3 });
      expect((await stats()).lowStockCount).toBe(before + 1);

      await createVariant(testApp.db, { productId: product.id, stock: 5 });
      expect((await stats()).lowStockCount).toBe(before + 2);

      await createVariant(testApp.db, { productId: product.id, stock: 6 });
      await createVariant(testApp.db, { productId: product.id, stock: 0, isActive: false });
      expect((await stats()).lowStockCount).toBe(before + 2);

      const archived = await createReviewableProduct(testApp.db);
      await createVariant(testApp.db, { productId: archived.id, stock: 1 });
      expect((await stats()).lowStockCount).toBe(before + 3);
      await testApp.db
        .update(products)
        .set({ status: 'ARCHIVED' })
        .where(eq(products.id, archived.id));
      expect((await stats()).lowStockCount).toBe(before + 2);
    });

    it('agrees with the low-stock list of the inventory', async () => {
      const listed = (
        await request(testApp.app.getHttpServer())
          .get('/api/v1/admin/inventory?lowStock=true')
          .set(admin)
          .expect(200)
      ).body as { total: number };

      expect((await stats()).lowStockCount).toBe(listed.total);
    });

    it('counts the hidden reviews, not the published ones', async () => {
      const before = (await stats()).hiddenReviewsCount;
      const product = await createReviewableProduct(testApp.db);
      const [one, two] = await Promise.all([createUser(testApp.db), createUser(testApp.db)]);
      const base = { productId: product.id, rating: 3, title: 'Titre', body: 'Texte' };

      await testApp.db.insert(reviews).values({ ...base, userId: one.id, status: 'HIDDEN' });
      expect((await stats()).hiddenReviewsCount).toBe(before + 1);

      await testApp.db.insert(reviews).values({ ...base, userId: two.id, status: 'PUBLISHED' });
      expect((await stats()).hiddenReviewsCount).toBe(before + 1);
    });
  });
});
