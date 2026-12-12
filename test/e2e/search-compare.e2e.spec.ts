import type { CompareResponse, SuggestionsResponse } from '../../src/modules/catalog/catalog.types';
import { buildIdsQuery } from '../../src/modules/products/listing/listing-sql';
import { startTestApp, type TestApp } from '../helpers/test-app';

describe('suggestions, compare and search indexes', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('GET /search/suggestions', () => {
    it('returns products, categories and brands within their limits', async () => {
      const { body, headers } = await testApp.getJson<SuggestionsResponse>(
        '/search/suggestions?q=iph',
      );

      expect(body.products.length).toBeGreaterThan(0);
      expect(body.products.length).toBeLessThanOrEqual(5);
      expect(body.products[0].name).toMatch(/iphone/i);
      expect(body.categories.map((category) => category.slug)).toContain('iphone');
      expect(body.categories.length).toBeLessThanOrEqual(3);
      expect(headers['cache-control']).toBe('public, max-age=30');
    });

    it('matches brands without accents or case, and tolerates a typo', async () => {
      const brands = await testApp.getJson<SuggestionsResponse>('/search/suggestions?q=APP');
      const typo = await testApp.getJson<SuggestionsResponse>('/search/suggestions?q=macbok');

      expect(brands.body.brands.map((brand) => brand.slug)).toContain('apple');
      expect(typo.body.products.map((product) => product.name)).toContain(
        'MacBook Air 13 pouces M4',
      );
    });

    it('needs at least two characters', async () => {
      const { body } = await testApp.getJson<{ code: string }>('/search/suggestions?q=i', 400);

      expect(body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /products/compare', () => {
    it('aligns the specs of two products of the same category', async () => {
      const { body } = await testApp.getJson<CompareResponse>(
        '/products/compare?slugs=iphone-17-pro-max,iphone-17-pro',
      );
      const screen = body.rows.find((row) => row.key === 'screen_size');

      expect(body.category.slug).toBe('iphone');
      expect(body.products.map((card) => card.slug)).toEqual([
        'iphone-17-pro-max',
        'iphone-17-pro',
      ]);
      expect(screen?.values[0]).toBe('6,9 pouces');
      expect(screen?.allEqual).toBe(false);
      expect(body.rows.every((row) => row.values.length === 2)).toBe(true);
    });

    it.each([
      ['a single product', 'slugs=iphone-17-pro-max'],
      ['four products', 'slugs=a,b,c,d'],
      ['products of different categories', 'slugs=iphone-17-pro-max,galaxy-a36-5g'],
    ])('rejects %s', async (_name, query) => {
      const { body } = await testApp.getJson<{ code: string }>(`/products/compare?${query}`, 400);

      expect(body.code).toBe('VALIDATION_ERROR');
    });

    it('answers 404 for an unknown product', async () => {
      const { body } = await testApp.getJson<{ code: string }>(
        '/products/compare?slugs=iphone-17-pro-max,nope',
        404,
      );

      expect(body.code).toBe('NOT_FOUND');
    });
  });

  describe('search indexes', () => {
    // A 70-row table is read faster than it is indexed, so the planner prefers a scan.
    // With sequential scans disabled it shows which indexes the search could use.
    it('can use the full-text and trigram indexes for a search', async () => {
      const pool = testApp.db.$client;
      const { rows: categoryRows } = await pool.query<{ id: string }>('select id from categories');
      const query = buildIdsQuery(
        { categoryIds: categoryRows.map((row) => row.id), q: 'ipone', attrs: [] },
        'relevance',
        1,
        24,
      );

      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query('set local enable_seqscan = off');
        const plan = await client.query(`explain (format json) ${query.text}`, query.params);
        const text = JSON.stringify(plan.rows[0]);

        expect(text).toContain('products_search_fts_idx');
        expect(text).toContain('products_name_trgm_idx');
      } finally {
        await client.query('rollback');
        client.release();
      }
    });
  });
});
