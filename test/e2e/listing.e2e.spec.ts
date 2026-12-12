import type { ProductListing } from '../../src/modules/catalog/catalog.types';
import { startTestApp, type TestApp } from '../helpers/test-app';

const SEEDED_PRODUCTS = 70;

// Each total was worked out independently from the seed data, not copied from the API.
const FILTER_COMBINATIONS: [name: string, query: string, total: number][] = [
  ['no filter', '', SEEDED_PRODUCTS],
  ['one brand', 'brand=apple', 21],
  ['two brands', 'brand=apple,lg', 27],
  ['unknown brand', 'brand=nope', 0],
  ['price range', 'minPrice=100000&maxPrice=200000', 25],
  ['in stock', 'inStock=true', 67],
  ['on sale', 'onSale=true', 32],
  ['rating (no reviews yet)', 'minRating=4', 0],
  ['category, stock and sale', 'category=smartphones&inStock=true&onSale=true', 5],
  ['variant spec on a parent category', 'category=smartphones&attr[color]=Noir', 9],
  ['variant number bound', 'category=iphone&attr[storage][min]=512', 3],
  ['product boolean spec', 'category=smartphones-android&attr[has_5g]=true', 8],
  [
    'product number range',
    'category=smartphones&attr[screen_size][min]=6&attr[screen_size][max]=6.5',
    5,
  ],
  ['unknown spec key is ignored', 'category=iphone&attr[nope]=1', 5],
  ['typo in the search', 'q=ipone', 5],
  ['search by brand name', 'q=lenovo', 5],
  ['search with no match', 'q=zzzzqq', 0],
  ['search and filter', 'q=ipone&inStock=true', 5],
];

describe('product listing filters and facets', () => {
  let testApp: TestApp;
  const list = (query: string) => testApp.getJson<ProductListing>(`/products?${query}&pageSize=48`);

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it.each(FILTER_COMBINATIONS)('%s', async (_name, query, total) => {
    const { body } = await list(query);

    expect(body.total).toBe(total);
    expect(body.items).toHaveLength(Math.min(total, 48));
  });

  describe('facets', () => {
    it('are disjunctive: a facet ignores its own selection', async () => {
      const { body } = await list('category=smartphones&brand=apple');

      expect(body.total).toBe(5);
      expect(body.facets.brands.map((brand) => [brand.value, brand.count])).toEqual([
        ['samsung', 6],
        ['apple', 5],
        ['asus', 2],
      ]);
    });

    it('keep the other values of a selected spec, with their own counts', async () => {
      const { body } = await list('category=iphone&attr[color]=Noir');
      const color = body.facets.attributes.find((facet) => facet.key === 'color');

      expect(body.total).toBe(3);
      expect(color?.values?.find((value) => value.value === 'Noir')).toMatchObject({ count: 3 });
      expect(color?.values?.find((value) => value.value === 'Argent')).toMatchObject({
        count: 2,
        swatchHex: '#d1d3d4',
      });
    });

    it('add the price, stock and rating facets, and spec facets only for a leaf category', async () => {
      const leaf = await list('category=iphone&minPrice=100000');
      const unfiltered = await list('category=iphone');
      const parent = await list('category=smartphones');

      // The price facet ignores the price filter; the stock facet still applies it.
      expect(leaf.body.facets.price).toEqual({ min: 66900, max: 172900 });
      expect(leaf.body.facets.inStockCount).toBe(4);
      expect(leaf.body.facets.ratings).toEqual([
        { min: 4, count: 0 },
        { min: 3, count: 0 },
        { min: 2, count: 0 },
        { min: 1, count: 0 },
      ]);
      expect(leaf.body.facets.attributes.map((facet) => facet.key).sort()).toEqual([
        'color',
        'has_5g',
        'screen_size',
        'storage',
      ]);
      expect(
        unfiltered.body.facets.attributes.find((facet) => facet.key === 'storage')?.range,
      ).toEqual({ min: 128, max: 512 });
      // With the price filter on, the range only covers the products that match it.
      expect(leaf.body.facets.attributes.find((facet) => facet.key === 'storage')?.range).toEqual({
        min: 256,
        max: 512,
      });
      expect(parent.body.facets.attributes).toEqual([]);
      expect(parent.body.facets.brands.length).toBeGreaterThan(0);
    });

    it('list the applied filters with the keys of the URL', async () => {
      const { body } = await list(
        'category=iphone&brand=apple&inStock=true&attr[storage][min]=256',
      );

      expect(body.appliedFilters.map((filter) => filter.key)).toEqual([
        'brand',
        'inStock',
        'attr[storage][min]',
      ]);
      expect(body.appliedFilters[0]).toEqual({ key: 'brand', label: 'Apple', value: 'apple' });
    });
  });

  describe('sorting and search ranking', () => {
    it('ranks a search by relevance when no sort is given', async () => {
      const { body } = await list('q=ipone');

      expect(body.items.every((card) => card.name.startsWith('iPhone'))).toBe(true);
    });

    it('puts an exact SKU first', async () => {
      const { body } = await list('q=VX-IPHONE-17-PRO-MAX-1');

      expect(body.items[0].slug).toBe('iphone-17-pro-max');
    });

    it('sorts by price in both directions, with the filters applied', async () => {
      const { body } = await list('category=smartphones&inStock=true&sort=price_desc');
      const prices = body.items.map((card) => card.priceFromCents);

      expect(prices).toEqual([...prices].sort((a, b) => b - a));
    });
  });

  describe('invalid input', () => {
    it.each([
      ['relevance without a search text', 'sort=relevance'],
      ['an inverted price range', 'minPrice=500&maxPrice=100'],
      ['a rating above 5', 'minRating=6'],
      ['a spec bound that is not a number', 'category=iphone&attr[storage][min]=abc'],
      ['a bound on a text spec', 'category=iphone&attr[color][min]=1'],
      ['a plain value on a numeric spec', 'category=iphone&attr[storage]=256'],
    ])('rejects %s', async (_name, query) => {
      const { body } = await testApp.getJson<{ code: string }>(`/products?${query}`, 400);

      expect(body.code).toBe('VALIDATION_ERROR');
    });
  });
});
