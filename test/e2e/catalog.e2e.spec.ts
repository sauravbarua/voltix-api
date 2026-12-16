import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { AppConfig } from '../../src/config/app.config';
import { configureApp } from '../../src/configure-app';
import { categories, products } from '../../src/database/schema';
import type {
  BrandSummary,
  CategoryDetail,
  CategoryTreeNode,
  HomeResponse,
  ProductCard,
  ProductDetail,
  ProductListing,
  SitemapResponse,
} from '../../src/modules/catalog/catalog.types';
import { startTestDatabase, type TestDatabase } from '../helpers/test-database';

const SEEDED_PRODUCTS = 70;

describe('public catalog API', () => {
  let database: TestDatabase;
  let db: ReturnType<typeof drizzle>;
  let app: NestExpressApplication;

  async function getJson<T>(path: string, status = 200) {
    const response = await request(app.getHttpServer()).get(`/api/v1${path}`);
    if (response.status !== status) {
      throw new Error(`GET ${path} -> ${response.status} ${response.text}`);
    }
    return { body: response.body as T, headers: response.headers };
  }

  beforeAll(async () => {
    database = await startTestDatabase();
    Object.assign(process.env, {
      NODE_ENV: 'test',
      PORT: '4000',
      WEB_ORIGIN: 'http://localhost:3000',
      SWAGGER_ENABLED: 'false',
      DATABASE_URL: database.url,
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app, app.get(AppConfig));
    await app.init();
    db = drizzle(database.url);
    // The container stops while idle connections close; without a listener the pool's `error` event is thrown.
    db.$client.on('error', () => undefined);
  });

  afterAll(async () => {
    await app?.close();
    await db?.$client.end();
    await database?.stop();
  });

  describe('brands', () => {
    it('lists brands by name with product counts and a public cache header', async () => {
      const { body, headers } = await getJson<{ items: BrandSummary[] }>('/brands');

      expect(body.items.map((brand) => brand.slug)).toEqual([
        'acer',
        'apple',
        'asus',
        'hp',
        'lenovo',
        'lg',
        'microsoft',
        'samsung',
      ]);
      expect(body.items.reduce((sum, brand) => sum + brand.productCount, 0)).toBe(SEEDED_PRODUCTS);
      expect(headers['cache-control']).toBe('public, max-age=30');
    });

    it('returns one brand, and a stable error body without caching for an unknown one', async () => {
      const { body } = await getJson<BrandSummary>('/brands/apple');
      expect(body).toMatchObject({ name: 'Apple', logo: null });

      const missing = await getJson<{ statusCode: number; code: string }>('/brands/nope', 404);
      expect(missing.body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
      expect(missing.headers['cache-control']).toBeUndefined();
    });
  });

  describe('categories', () => {
    it('returns the tree with rolled-up product counts', async () => {
      const { body } = await getJson<{ items: CategoryTreeNode[] }>('/categories/tree');

      expect(body.items).toHaveLength(8);
      expect(body.items[0].slug).toBe('smartphones');
      expect(body.items[0].children.map((child) => child.slug)).toEqual([
        'iphone',
        'smartphones-android',
      ]);
      expect(body.items.reduce((sum, node) => sum + node.productCount, 0)).toBe(SEEDED_PRODUCTS);
    });

    it('returns a category with its breadcrumb from the root', async () => {
      const { body } = await getJson<CategoryDetail>('/categories/iphone');

      expect(body.breadcrumb.map((item) => item.slug)).toEqual(['smartphones', 'iphone']);
      expect(body.children).toEqual([]);
    });
  });

  describe('product listing', () => {
    it('paginates with a total', async () => {
      const first = await getJson<ProductListing>('/products');
      const third = await getJson<ProductListing>('/products?page=3');
      const beyond = await getJson<ProductListing>('/products?page=4');

      expect(first.body).toMatchObject({ page: 1, pageSize: 24, total: SEEDED_PRODUCTS });
      expect(first.body.items).toHaveLength(24);
      expect(third.body.items).toHaveLength(SEEDED_PRODUCTS - 48);
      expect(beyond.body.items).toEqual([]);
    });

    it('includes descendant categories', async () => {
      const parent = await getJson<ProductListing>('/products?category=smartphones');
      const iphones = await getJson<ProductListing>('/products?category=iphone');
      const androids = await getJson<ProductListing>('/products?category=smartphones-android');

      expect(parent.body.total).toBe(iphones.body.total + androids.body.total);
      expect(parent.body.category?.children).toHaveLength(2);
    });

    it('filters by brand', async () => {
      const apple = await getJson<ProductListing>('/products?brand=apple&pageSize=48');
      const both = await getJson<ProductListing>('/products?brand=apple,lg&pageSize=48');
      const brand = await getJson<BrandSummary>('/brands/apple');

      expect(apple.body.total).toBe(brand.body.productCount);
      expect(apple.body.items.every((item) => item.brand.slug === 'apple')).toBe(true);
      expect(both.body.total).toBeGreaterThan(apple.body.total);
    });

    it('sorts by price across pages without repeating a product', async () => {
      const first = await getJson<ProductListing>('/products?sort=price_asc&pageSize=48');
      const second = await getJson<ProductListing>('/products?sort=price_asc&pageSize=48&page=2');
      const items = [...first.body.items, ...second.body.items];
      const prices = items.map((item) => item.priceFromCents);

      expect(items).toHaveLength(SEEDED_PRODUCTS);
      expect(new Set(items.map((item) => item.id)).size).toBe(SEEDED_PRODUCTS);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
    });

    it('rejects invalid query values with VALIDATION_ERROR', async () => {
      const tooBig = await getJson<{ code: string; details: unknown[] }>(
        '/products?pageSize=49',
        400,
      );
      const badSort = await getJson<{ code: string }>('/products?sort=relevance', 400);

      expect(tooBig.body.code).toBe('VALIDATION_ERROR');
      expect(tooBig.body.details).toHaveLength(1);
      expect(badSort.body.code).toBe('VALIDATION_ERROR');
    });

    it('answers 404 for an unknown category', async () => {
      const { body } = await getJson<{ code: string }>('/products?category=nope', 404);

      expect(body.code).toBe('NOT_FOUND');
    });

    it('shows a product with no stock as out of stock', async () => {
      const { body } = await getJson<ProductListing>(
        '/products?category=smartphones-android&pageSize=48',
      );
      const card = body.items.find((item) => item.slug === 'zenfone-12-ultra');

      expect(card).toMatchObject({ availability: 'OUT_OF_STOCK', lowStockQuantity: null });
    });
  });

  describe('product detail', () => {
    it('returns the full detail shape', async () => {
      const { body } = await getJson<ProductDetail>('/products/iphone-17-pro-max');

      expect(body.brand).toMatchObject({ slug: 'apple', logo: null });
      expect(body.breadcrumb.map((item) => item.slug)).toEqual(['smartphones', 'iphone']);
      expect(body.axes.map((axis) => axis.key)).toEqual(['color', 'storage']);
      expect(body.axes[0].values.every((value) => value.swatchHex !== null)).toBe(true);
      expect(body.variants).toHaveLength(3);
      expect(body.variants.map((variant) => variant.id)).toContain(body.defaultVariantId);
      expect(body.specGroups.flatMap((group) => group.items)).toContainEqual({
        label: "Taille d'écran",
        value: '6,9',
        unit: 'pouces',
      });
      expect(body.seo.title).toBe('iPhone 17 Pro Max | Voltix');
    });

    it('derives each variant availability from its stock', async () => {
      const air = await getJson<ProductDetail>('/products/iphone-air');
      const pro = await getJson<ProductDetail>('/products/iphone-17-pro');
      const lowStock = air.body.variants.find((item) => item.attributes.color === 'Bleu ciel');
      const soldOut = pro.body.variants.find((item) => item.attributes.storage === '512');

      expect(lowStock).toMatchObject({ availability: 'LOW_STOCK', lowStockQuantity: 3 });
      expect(soldOut).toMatchObject({ availability: 'OUT_OF_STOCK', lowStockQuantity: null });
    });

    it('answers 404 for an unknown product', async () => {
      await getJson('/products/nope', 404);
    });

    it('lists related products of the same category, closest in price first', async () => {
      const { body } = await getJson<{ items: ProductCard[] }>(
        '/products/iphone-17-pro-max/related',
      );

      expect(body.items.map((item) => item.slug)).toEqual([
        'iphone-17-pro',
        'iphone-air',
        'iphone-17',
        'iphone-16e',
      ]);
    });
  });

  describe('home and sitemap', () => {
    it('builds the home sections', async () => {
      const { body } = await getJson<HomeResponse>('/home');

      expect(body.categories).toHaveLength(8);
      expect(body.deals).toHaveLength(8);
      expect(body.deals.every((card) => card.badges.includes('SALE'))).toBe(true);
      expect(body.newArrivals).toHaveLength(8);
      expect(body.newArrivals[0]).toMatchObject({ slug: 'iphone-17-pro-max' });
      expect(body.newArrivals[0].badges).toContain('NEW');
      expect(body.topBrands.length).toBeLessThanOrEqual(8);
    });

    it('lists every visible product, category and brand', async () => {
      const { body } = await getJson<SitemapResponse>('/sitemap');

      expect(body.products).toHaveLength(SEEDED_PRODUCTS);
      expect(body.categories).toHaveLength(28);
      expect(body.brands).toHaveLength(8);
    });
  });

  describe('visibility', () => {
    it('hides a product that is not ACTIVE', async () => {
      await db.update(products).set({ status: 'DRAFT' }).where(eq(products.slug, 'iphone-air'));
      try {
        await getJson('/products/iphone-air', 404);
        const { body } = await getJson<ProductListing>('/products');
        expect(body.total).toBe(SEEDED_PRODUCTS - 1);
      } finally {
        await db.update(products).set({ status: 'ACTIVE' }).where(eq(products.slug, 'iphone-air'));
      }
    });

    it('hides the products of an inactive category everywhere', async () => {
      const androids = await getJson<ProductListing>('/products?category=smartphones-android');
      await db.update(categories).set({ isActive: false }).where(eq(categories.slug, 'iphone'));
      try {
        await getJson('/categories/iphone', 404);
        await getJson('/products/iphone-17', 404);
        const smartphones = await getJson<ProductListing>('/products?category=smartphones');
        expect(smartphones.body.total).toBe(androids.body.total);
        const sitemap = await getJson<SitemapResponse>('/sitemap');
        expect(sitemap.body.categories).toHaveLength(27);
      } finally {
        await db.update(categories).set({ isActive: true }).where(eq(categories.slug, 'iphone'));
      }
    });
  });
});
