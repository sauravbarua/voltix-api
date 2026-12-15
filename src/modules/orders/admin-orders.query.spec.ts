import { adminOrdersQuerySchema } from './admin-orders.query';

describe('adminOrdersQuerySchema', () => {
  it('has the paging of the customer list and no filter by default', () => {
    expect(adminOrdersQuerySchema.parse({})).toEqual({ page: 1, pageSize: 10 });
  });

  it('reads a status and a trimmed search', () => {
    expect(adminOrdersQuerySchema.parse({ status: 'PAID', search: '  VX-2026  ' })).toEqual({
      page: 1,
      pageSize: 10,
      status: 'PAID',
      search: 'VX-2026',
    });
  });

  it.each([
    { status: 'LOST' },
    { status: 'paid' },
    { search: 'a'.repeat(101) },
    { pageSize: '51' },
  ])('rejects %j', (query) => {
    expect(adminOrdersQuerySchema.safeParse(query).success).toBe(false);
  });
});
