import { listProductsQuerySchema } from './list-products.query';

describe('listProductsQuerySchema', () => {
  it('applies the defaults and leaves every filter unset', () => {
    expect(listProductsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 24 });
  });

  it('reads query-string numbers and splits the brand list', () => {
    const query = listProductsQuerySchema.parse({ brand: 'apple, lg,', page: '2', pageSize: '48' });

    expect(query).toMatchObject({ brand: ['apple', 'lg'], page: 2, pageSize: 48 });
  });

  it('reads prices, rating and flags', () => {
    const query = listProductsQuerySchema.parse({
      minPrice: '10000',
      maxPrice: '50000',
      minRating: '4',
      inStock: 'true',
      onSale: 'false',
      q: '  iphone  ',
    });

    expect(query).toMatchObject({
      minPrice: 10000,
      maxPrice: 50000,
      minRating: 4,
      inStock: true,
      onSale: undefined,
      q: 'iphone',
    });
  });

  it('treats an empty search text as no search', () => {
    expect(listProductsQuerySchema.parse({ q: '   ' }).q).toBeUndefined();
  });

  it('keeps unknown keys so spec filters can be read', () => {
    const query = listProductsQuerySchema.parse({ 'attr[color]': 'Noir' });

    expect(query['attr[color]']).toBe('Noir');
  });

  it('rejects out-of-range values and unknown sorts', () => {
    expect(listProductsQuerySchema.safeParse({ pageSize: '49' }).success).toBe(false);
    expect(listProductsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(listProductsQuerySchema.safeParse({ minRating: '6' }).success).toBe(false);
    expect(listProductsQuerySchema.safeParse({ sort: 'cheapest' }).success).toBe(false);
  });

  it('allows relevance only with a search text', () => {
    expect(listProductsQuerySchema.safeParse({ sort: 'relevance' }).success).toBe(false);
    expect(listProductsQuerySchema.safeParse({ sort: 'relevance', q: 'iphone' }).success).toBe(
      true,
    );
  });

  it('rejects an inverted price range', () => {
    expect(listProductsQuerySchema.safeParse({ minPrice: '500', maxPrice: '100' }).success).toBe(
      false,
    );
  });
});
