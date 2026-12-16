import {
  adminReviewsSchema,
  createReviewSchema,
  listReviewsSchema,
  updateReviewSchema,
} from './review.bodies';

const valid = { rating: 4, title: 'Très bien', body: 'Un bon produit.' };

describe('review bodies', () => {
  it('accepts a review and trims its texts', () => {
    expect(createReviewSchema.parse({ ...valid, title: '  Très bien  ' })).toEqual(valid);
  });

  it.each([
    ['a rating of 0', { rating: 0 }],
    ['a rating of 6', { rating: 6 }],
    ['a fractional rating', { rating: 3.5 }],
    ['a rating given as text', { rating: '4' }],
    ['a blank title', { title: '   ' }],
    ['a title of 101 characters', { title: 'a'.repeat(101) }],
    ['a body of 2001 characters', { body: 'a'.repeat(2001) }],
    ['a missing body', { body: undefined }],
  ])('refuses %s', (_name, change) => {
    expect(createReviewSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it('accepts the limits: a title of 100 and a body of 2000 characters', () => {
    expect(
      createReviewSchema.safeParse({ ...valid, title: 'a'.repeat(100), body: 'b'.repeat(2000) })
        .success,
    ).toBe(true);
  });

  it('lets an edit send some fields, but not none', () => {
    expect(updateReviewSchema.safeParse({ rating: 2 }).success).toBe(true);
    expect(updateReviewSchema.safeParse({}).success).toBe(false);
    expect(updateReviewSchema.safeParse({ rating: 9 }).success).toBe(false);
  });

  it('defaults the listing to the newest reviews, 10 per page', () => {
    expect(listReviewsSchema.parse({})).toEqual({ sort: 'newest', page: 1, pageSize: 10 });
    expect(listReviewsSchema.parse({ sort: 'rating_desc', rating: '5', page: '2' })).toMatchObject({
      sort: 'rating_desc',
      rating: 5,
      page: 2,
    });
  });

  it.each([
    ['an unknown sort', { sort: 'helpful' }],
    ['a rating of 6', { rating: '6' }],
    ['a page of 0', { page: '0' }],
    ['a page size of 51', { pageSize: '51' }],
  ])('refuses a listing with %s', (_name, query) => {
    expect(listReviewsSchema.safeParse(query).success).toBe(false);
  });

  it('filters the admin list by a known status only', () => {
    expect(adminReviewsSchema.parse({ status: 'HIDDEN' })).toMatchObject({
      status: 'HIDDEN',
      pageSize: 20,
    });
    expect(adminReviewsSchema.safeParse({ status: 'DELETED' }).success).toBe(false);
  });
});
