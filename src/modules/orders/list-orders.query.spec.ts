import { listOrdersQuerySchema } from './list-orders.query';

describe('listOrdersQuerySchema', () => {
  it('defaults to the first page of 10', () => {
    expect(listOrdersQuerySchema.parse({})).toEqual({ page: 1, pageSize: 10 });
  });

  it('reads numbers from the query string', () => {
    expect(listOrdersQuerySchema.parse({ page: '3', pageSize: '50' })).toEqual({
      page: 3,
      pageSize: 50,
    });
  });

  it.each([{ page: '0' }, { page: '1.5' }, { pageSize: '51' }, { pageSize: '0' }, { page: 'abc' }])(
    'rejects %j',
    (query) => {
      expect(listOrdersQuerySchema.safeParse(query).success).toBe(false);
    },
  );
});
