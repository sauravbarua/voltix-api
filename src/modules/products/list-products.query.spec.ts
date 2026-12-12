import { listProductsQuerySchema } from './list-products.query';

describe('listProductsQuerySchema', () => {
  it('applies the defaults', () => {
    expect(listProductsQuerySchema.parse({})).toEqual({ sort: 'newest', page: 1, pageSize: 24 });
  });

  it('reads query-string numbers and splits the brand list', () => {
    const query = listProductsQuerySchema.parse({ brand: 'apple, lg,', page: '2', pageSize: '48' });

    expect(query).toMatchObject({ brand: ['apple', 'lg'], page: 2, pageSize: 48 });
  });

  it('rejects out-of-range paging and unknown sorts', () => {
    expect(listProductsQuerySchema.safeParse({ pageSize: '49' }).success).toBe(false);
    expect(listProductsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(listProductsQuerySchema.safeParse({ sort: 'relevance' }).success).toBe(false);
  });
});
