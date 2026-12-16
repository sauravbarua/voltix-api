import { eq } from 'drizzle-orm';
import request from 'supertest';
import { products, reviews } from '../../src/database/schema';
import type { Order } from '../../src/modules/orders/order.types';
import type { ProductDetail } from '../../src/modules/catalog/catalog.types';
import type {
  AdminReview,
  Eligibility,
  MyReview,
  Review,
  ReviewPage,
} from '../../src/modules/reviews/review.types';
import { createUser, type OrderRow } from '../factories';
import { authHeaders } from '../helpers/auth';
import {
  buyProduct,
  createReviewableProduct,
  ratingMismatches,
  type ReviewableProduct,
} from '../helpers/review-fixtures';
import { withoutThrottling } from '../helpers/no-throttle';
import { startTestApp, type TestApp } from '../helpers/test-app';

type Headers = { Authorization: string };
const NO_SUCH_ID = 'b0b0b0b0-0000-4000-8000-000000000000';

describe('reviews', () => {
  let testApp: TestApp;
  let admin: Headers;
  const http = () => request(testApp.app.getHttpServer());
  const as = (headers: Headers) => ({
    get: (path: string) => http().get(`/api/v1${path}`).set(headers),
    post: (path: string) => http().post(`/api/v1${path}`).set(headers),
    patch: (path: string) => http().patch(`/api/v1${path}`).set(headers),
    delete: (path: string) => http().delete(`/api/v1${path}`).set(headers),
  });
  const valid = { rating: 5, title: 'Excellent', body: 'Je recommande.' };

  /** A customer who paid for the product (unless told otherwise). */
  async function customer(product?: ReviewableProduct, status: OrderRow['status'] = 'DELIVERED') {
    const user = await createUser(testApp.db);
    if (product) await buyProduct(testApp.db, user.id, product, status);
    const headers = await authHeaders(user);
    return { user, headers, api: as(headers) };
  }
  const review = async (
    api: ReturnType<typeof as>,
    product: ReviewableProduct,
    body: object = valid,
  ) => (await api.post(`/products/${product.slug}/reviews`).send(body).expect(201)).body as Review;
  const detail = async (product: ReviewableProduct) =>
    (await http().get(`/api/v1/products/${product.slug}`).expect(200)).body as ProductDetail;
  const publicList = async (product: ReviewableProduct, query = '') =>
    (await http().get(`/api/v1/products/${product.slug}/reviews${query}`).expect(200))
      .body as ReviewPage<Review>;
  const rowOf = async (id: string) =>
    (await testApp.db.select().from(reviews).where(eq(reviews.id, id)))[0];

  beforeAll(async () => {
    testApp = await startTestApp(withoutThrottling);
    admin = await authHeaders(await createUser(testApp.db, { role: 'ADMIN' }));
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('access', () => {
    it('lists reviews without a login, and needs a login for everything else', async () => {
      const product = await createReviewableProduct(testApp.db);

      await http().get(`/api/v1/products/${product.slug}/reviews`).expect(200);
      await http().get(`/api/v1/products/${product.slug}/reviews/eligibility`).expect(401);
      await http().post(`/api/v1/products/${product.slug}/reviews`).send(valid).expect(401);
      await http().patch(`/api/v1/reviews/${NO_SUCH_ID}`).send({ rating: 1 }).expect(401);
      await http().delete(`/api/v1/reviews/${NO_SUCH_ID}`).expect(401);
      await http().get('/api/v1/me/reviews').expect(401);
      await http().get('/api/v1/admin/reviews').expect(401);
    });

    it('keeps customer routes for customers and moderation for admins', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const adminApi = as(admin);

      await adminApi.get(`/products/${product.slug}/reviews/eligibility`).expect(403);
      await adminApi.post(`/products/${product.slug}/reviews`).send(valid).expect(403);
      await adminApi.get('/me/reviews').expect(403);
      await api.get('/admin/reviews').expect(403);
      await api.post(`/admin/reviews/${NO_SUCH_ID}/hide`).expect(403);
    });

    it('answers 404 for a product that is not on sale or does not exist', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      await testApp.db.update(products).set({ status: 'DRAFT' }).where(eq(products.id, product.id));

      await http().get(`/api/v1/products/${product.slug}/reviews`).expect(404);
      await api.get(`/products/${product.slug}/reviews/eligibility`).expect(404);
      await api.post(`/products/${product.slug}/reviews`).send(valid).expect(404);
      await http().get('/api/v1/products/no-such-product/reviews').expect(404);
    });
  });

  describe('eligibility', () => {
    it('says why a customer who never bought the product cannot review it', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer();

      const response = await api.get(`/products/${product.slug}/reviews/eligibility`).expect(200);

      expect(response.body).toEqual({ canReview: false, reason: 'NOT_PURCHASED', reviewId: null });
    });

    it.each(['PAID', 'SHIPPED', 'DELIVERED'] as const)(
      'lets a customer with a %s order review',
      async (status) => {
        const product = await createReviewableProduct(testApp.db);
        const { api } = await customer(product, status);

        expect(
          (await api.get(`/products/${product.slug}/reviews/eligibility`).expect(200)).body,
        ).toEqual({
          canReview: true,
          reason: null,
          reviewId: null,
        });
      },
    );

    it.each(['PENDING_PAYMENT', 'CANCELLED', 'EXPIRED'] as const)(
      'does not count a %s order',
      async (status) => {
        const product = await createReviewableProduct(testApp.db);
        const { api } = await customer(product, status);

        const body = (await api.get(`/products/${product.slug}/reviews/eligibility`).expect(200))
          .body as Eligibility;

        expect(body).toMatchObject({ canReview: false, reason: 'NOT_PURCHASED' });
      },
    );

    it("does not count somebody else's order, or another product", async () => {
      const product = await createReviewableProduct(testApp.db);
      const other = await createReviewableProduct(testApp.db);
      await customer(product);
      const { api } = await customer(other);

      const body = (await api.get(`/products/${product.slug}/reviews/eligibility`).expect(200))
        .body as Eligibility;

      expect(body.canReview).toBe(false);
    });

    it("points to the customer's own review once it exists", async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product);

      const body = (await api.get(`/products/${product.slug}/reviews/eligibility`).expect(200))
        .body as Eligibility;

      expect(body).toEqual({ canReview: false, reason: 'ALREADY_REVIEWED', reviewId: created.id });
    });
  });

  describe('POST /products/:slug/reviews', () => {
    it('publishes at once, shows the author as first name and initial, and updates the product rating', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);

      const created = await review(api, product, {
        rating: 4,
        title: '  Bien  ',
        body: '  Très bien.  ',
      });

      expect(created).toMatchObject({
        rating: 4,
        title: 'Bien',
        body: 'Très bien.',
        authorName: 'Test C.',
      });
      expect(created.createdAt).toBe(created.updatedAt);
      expect((await rowOf(created.id)).status).toBe('PUBLISHED');
      expect((await detail(product)).rating).toEqual({
        average: 4,
        count: 1,
        distribution: { '1': 0, '2': 0, '3': 0, '4': 1, '5': 0 },
      });
      expect((await publicList(product)).items).toEqual([created]);
    });

    it('does not show the last name, the email or the user id', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api, user } = await customer(product);

      const created = await review(api, product);

      const text = JSON.stringify(created);
      expect(text).not.toContain(user.email);
      expect(text).not.toContain(user.id);
      expect(text).not.toContain('Customer');
    });

    it.each(['PAID', 'SHIPPED', 'DELIVERED'] as const)(
      'accepts a customer with a %s order',
      async (status) => {
        const product = await createReviewableProduct(testApp.db);
        const { api } = await customer(product, status);

        await review(api, product);
      },
    );

    it('answers 403 REVIEW_NOT_ALLOWED to a customer who did not buy the product, and keeps nothing', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer();

      const response = await api.post(`/products/${product.slug}/reviews`).send(valid).expect(403);

      expect(response.body).toMatchObject({ code: 'REVIEW_NOT_ALLOWED' });
      expect((await publicList(product)).total).toBe(0);
      expect((await detail(product)).rating.count).toBe(0);
    });

    it('answers 409 REVIEW_ALREADY_EXISTS to a second review, and keeps the first', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const first = await review(api, product);

      const response = await api
        .post(`/products/${product.slug}/reviews`)
        .send({ ...valid, rating: 1 })
        .expect(409);

      expect(response.body).toMatchObject({ code: 'REVIEW_ALREADY_EXISTS' });
      expect((await publicList(product)).items).toEqual([first]);
    });

    it.each([
      ['a rating of 0', { rating: 0 }],
      ['a rating of 6', { rating: 6 }],
      ['a rating as text', { rating: '5' }],
      ['a blank title', { title: '  ' }],
      ['a title of 101 characters', { title: 'a'.repeat(101) }],
      ['a body of 2001 characters', { body: 'a'.repeat(2001) }],
      ['no body', { body: undefined }],
    ])('refuses %s with 400', async (_name, change) => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);

      const response = await api
        .post(`/products/${product.slug}/reviews`)
        .send({ ...valid, ...change })
        .expect(400);

      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('accepts the limits: a title of 100 and a body of 2000 characters, and stores text as it is', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);

      const created = await review(api, product, {
        rating: 3,
        title: 'a'.repeat(100),
        body: `${'b'.repeat(1990)}<b>x</b>`,
      });

      expect(created.body.endsWith('<b>x</b>')).toBe(true);
    });

    it('lets two requests of one customer end with one review and one 409, never a 500', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);

      const responses = await Promise.all(
        Array.from({ length: 6 }, () => api.post(`/products/${product.slug}/reviews`).send(valid)),
      );

      expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
      expect(responses.filter((response) => response.status === 409)).toHaveLength(5);
      expect((await detail(product)).rating.count).toBe(1);
    });
  });

  describe('aggregates', () => {
    it('keeps the average to two decimals and the five counts', async () => {
      const product = await createReviewableProduct(testApp.db);
      for (const rating of [5, 5, 4]) {
        const { api } = await customer(product);
        await review(api, product, { ...valid, rating });
      }

      expect((await detail(product)).rating).toEqual({
        average: 4.67,
        count: 3,
        distribution: { '1': 0, '2': 0, '3': 0, '4': 1, '5': 2 },
      });
    });

    it('stays exact when many customers review the same product at the same time', async () => {
      const product = await createReviewableProduct(testApp.db);
      const ratings = [1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 5, 5, 4, 4, 3, 5];
      const customers = await Promise.all(ratings.map(() => customer(product)));

      const responses = await Promise.all(
        customers.map(({ api }, index) =>
          api.post(`/products/${product.slug}/reviews`).send({ ...valid, rating: ratings[index] }),
        ),
      );

      expect(responses.map((response) => response.status)).toEqual(ratings.map(() => 201));
      const sum = ratings.reduce((total, rating) => total + rating, 0);
      expect((await detail(product)).rating).toEqual({
        average: Math.round((sum / ratings.length) * 100) / 100,
        count: ratings.length,
        distribution: { '1': 2, '2': 2, '3': 3, '4': 4, '5': 5 },
      });
      expect(await ratingMismatches(testApp.db.$client)).toEqual([]);
    });

    it('stays exact when reviews are created, edited, deleted and hidden in parallel', async () => {
      const product = await createReviewableProduct(testApp.db);
      const writers = await Promise.all(Array.from({ length: 12 }, () => customer(product)));
      const first = await Promise.all(
        writers.slice(0, 8).map(({ api }) => review(api, product, { ...valid, rating: 5 })),
      );

      const answers = await Promise.all([
        ...writers
          .slice(0, 3)
          .map(({ api }, index) => api.patch(`/reviews/${first[index].id}`).send({ rating: 1 })),
        ...writers
          .slice(3, 5)
          .map(({ api }, index) => api.delete(`/reviews/${first[index + 3].id}`)),
        ...first.slice(5, 7).map((item) => as(admin).post(`/admin/reviews/${item.id}/hide`)),
        ...writers
          .slice(8)
          .map(({ api }) =>
            api.post(`/products/${product.slug}/reviews`).send({ ...valid, rating: 2 }),
          ),
      ]);

      expect(answers.map((answer) => answer.status)).toEqual([
        200, 200, 200, 204, 204, 200, 200, 201, 201, 201, 201,
      ]);
      // 8 first reviews: 3 edited to 1, 2 deleted, 2 hidden, 1 untouched, plus 4 new 2-star reviews.
      expect((await detail(product)).rating).toEqual({
        average: Math.round(((3 * 1 + 5 + 4 * 2) / 8) * 100) / 100,
        count: 8,
        distribution: { '1': 3, '2': 4, '3': 0, '4': 0, '5': 1 },
      });
      expect(await ratingMismatches(testApp.db.$client)).toEqual([]);
    });
  });

  describe('GET /products/:slug/reviews', () => {
    async function productWithReviews() {
      const product = await createReviewableProduct(testApp.db);
      const created: Review[] = [];
      for (const rating of [3, 5, 1, 5, 4]) {
        const { api } = await customer(product);
        created.push(await review(api, product, { ...valid, rating, title: `Note ${rating}` }));
        // Different timestamps, so the order is by date and not by the tie-break.
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      return { product, created };
    }

    it('lists the newest first, with the page, the page size and the total', async () => {
      const { product, created } = await productWithReviews();

      const page = await publicList(product);

      expect(page).toMatchObject({ page: 1, pageSize: 10, total: 5 });
      expect(page.items.map((item) => item.id)).toEqual(
        [...created].reverse().map((item) => item.id),
      );
    });

    it.each([
      ['oldest', ['Note 3', 'Note 5', 'Note 1', 'Note 5', 'Note 4']],
      ['rating_desc', ['Note 5', 'Note 5', 'Note 4', 'Note 3', 'Note 1']],
      ['rating_asc', ['Note 1', 'Note 3', 'Note 4', 'Note 5', 'Note 5']],
    ])('sorts by %s', async (sort, titles) => {
      const { product } = await productWithReviews();

      const page = await publicList(product, `?sort=${sort}`);

      expect(page.items.map((item) => item.title)).toEqual(titles);
    });

    it('breaks ties by the newest first', async () => {
      const { product, created } = await productWithReviews();

      const page = await publicList(product, '?sort=rating_desc');

      expect(page.items.slice(0, 2).map((item) => item.id)).toEqual([created[3].id, created[1].id]);
    });

    it('filters by rating and counts only the filtered reviews', async () => {
      const { product } = await productWithReviews();

      const page = await publicList(product, '?rating=5');

      expect(page.total).toBe(2);
      expect(page.items.every((item) => item.rating === 5)).toBe(true);
    });

    it('pages the list', async () => {
      const { product, created } = await productWithReviews();

      const second = await publicList(product, '?pageSize=2&page=2');

      expect(second).toMatchObject({ page: 2, pageSize: 2, total: 5 });
      expect(second.items.map((item) => item.id)).toEqual([created[2].id, created[1].id]);
      expect((await publicList(product, '?pageSize=2&page=9')).items).toEqual([]);
    });

    it.each(['sort=helpful', 'rating=6', 'rating=0', 'page=0', 'pageSize=51'])(
      'refuses ?%s',
      async (query) => {
        const product = await createReviewableProduct(testApp.db);

        await http().get(`/api/v1/products/${product.slug}/reviews?${query}`).expect(400);
      },
    );
  });

  describe('PATCH and DELETE /reviews/:id', () => {
    it('edits the review, keeps the creation date, moves the update date and recomputes the rating', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product, { ...valid, rating: 5 });

      const edited = (
        await api
          .patch(`/reviews/${created.id}`)
          .send({ rating: 2, title: 'Finalement bof' })
          .expect(200)
      ).body as Review;

      expect(edited).toMatchObject({
        id: created.id,
        rating: 2,
        title: 'Finalement bof',
        body: created.body,
      });
      expect(edited.createdAt).toBe(created.createdAt);
      expect(new Date(edited.updatedAt).getTime()).toBeGreaterThan(
        new Date(created.updatedAt).getTime(),
      );
      expect((await detail(product)).rating).toMatchObject({ average: 2, count: 1 });
    });

    it('refuses an empty edit and invalid values with 400', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product);

      await api.patch(`/reviews/${created.id}`).send({}).expect(400);
      await api.patch(`/reviews/${created.id}`).send({ rating: 7 }).expect(400);
      await api.patch('/reviews/not-a-uuid').send({ rating: 3 }).expect(400);
    });

    it("answers 404 for somebody else's review and for an unknown one, and changes nothing", async () => {
      const product = await createReviewableProduct(testApp.db);
      const owner = await customer(product);
      const created = await review(owner.api, product);
      const stranger = await customer(product);

      await stranger.api.patch(`/reviews/${created.id}`).send({ rating: 1 }).expect(404);
      await stranger.api.delete(`/reviews/${created.id}`).expect(404);
      await stranger.api.patch(`/reviews/${NO_SUCH_ID}`).send({ rating: 1 }).expect(404);

      expect((await publicList(product)).items).toEqual([created]);
    });

    it('deletes the review, puts the rating back, and lets the customer write a new one', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product);

      await api.delete(`/reviews/${created.id}`).expect(204);

      expect((await detail(product)).rating).toEqual({
        average: null,
        count: 0,
        distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      });
      await api.delete(`/reviews/${created.id}`).expect(404);
      await review(api, product, { ...valid, rating: 3 });
      expect((await detail(product)).rating).toMatchObject({ average: 3, count: 1 });
    });
  });

  describe('GET /me/reviews and the order flag', () => {
    it("lists the customer's own reviews with their product and status, and nobody else's", async () => {
      const first = await createReviewableProduct(testApp.db);
      const second = await createReviewableProduct(testApp.db);
      const mine = await customer(first);
      await buyProduct(testApp.db, mine.user.id, second);
      const other = await customer(first);
      await review(other.api, first);
      const one = await review(mine.api, first);
      const two = await review(mine.api, second, { ...valid, rating: 2 });
      await as(admin).post(`/admin/reviews/${two.id}/hide`).expect(200);

      const page = (await mine.api.get('/me/reviews').expect(200)).body as ReviewPage<MyReview>;

      expect(page).toMatchObject({ page: 1, pageSize: 10, total: 2 });
      expect(page.items.map((item) => [item.id, item.status, item.product.slug])).toEqual([
        [two.id, 'HIDDEN', second.slug],
        [one.id, 'PUBLISHED', first.slug],
      ]);
      expect(page.items[0].product).toEqual({
        name: expect.any(String) as string,
        slug: second.slug,
      });
    });

    it('turns the canReview flag of an order item off with a review, and back on when it is deleted', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api, user } = await customer();
      const order = await buyProduct(testApp.db, user.id, product);
      const flag = async () =>
        ((await api.get(`/orders/${order.id}`).expect(200)).body as Order).items[0].canReview;
      expect(await flag()).toBe(true);

      const created = await review(api, product);
      expect(await flag()).toBe(false);

      await api.delete(`/reviews/${created.id}`).expect(204);
      expect(await flag()).toBe(true);
    });
  });

  describe('moderation', () => {
    it('lists reviews for the admin with the product, the status and a filter', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product);
      await as(admin).post(`/admin/reviews/${created.id}/hide`).expect(200);

      const hidden = (await as(admin).get('/admin/reviews?status=HIDDEN&pageSize=100').expect(200))
        .body as ReviewPage<AdminReview>;
      const published = (
        await as(admin).get('/admin/reviews?status=PUBLISHED&pageSize=100').expect(200)
      ).body as ReviewPage<AdminReview>;

      expect(hidden.items.find((item) => item.id === created.id)).toMatchObject({
        status: 'HIDDEN',
        authorName: 'Test C.',
        product: { id: product.id, slug: product.slug },
      });
      expect(published.items.map((item) => item.id)).not.toContain(created.id);
      await as(admin).get('/admin/reviews?status=DELETED').expect(400);
    });

    it('takes a hidden review out of the list and the rating, and brings it back when shown again', async () => {
      const product = await createReviewableProduct(testApp.db);
      const first = await customer(product);
      const second = await customer(product);
      await review(first.api, product, { ...valid, rating: 5 });
      const bad = await review(second.api, product, { ...valid, rating: 1 });
      expect((await detail(product)).rating).toMatchObject({ average: 3, count: 2 });

      const hidden = (await as(admin).post(`/admin/reviews/${bad.id}/hide`).expect(200))
        .body as AdminReview;

      expect(hidden.status).toBe('HIDDEN');
      expect((await publicList(product)).total).toBe(1);
      expect((await detail(product)).rating).toMatchObject({ average: 5, count: 1 });
      const shown = (await as(admin).post(`/admin/reviews/${bad.id}/unhide`).expect(200))
        .body as AdminReview;
      expect(shown.status).toBe('PUBLISHED');
      expect((await publicList(product)).total).toBe(2);
      expect((await detail(product)).rating).toMatchObject({ average: 3, count: 2 });
    });

    it('is idempotent, and keeps the date of the last edit by the author', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product);

      const once = (await as(admin).post(`/admin/reviews/${created.id}/hide`).expect(200))
        .body as AdminReview;
      const twice = (await as(admin).post(`/admin/reviews/${created.id}/hide`).expect(200))
        .body as AdminReview;

      expect(twice).toEqual(once);
      expect(once.updatedAt).toBe(created.updatedAt);
      expect((await detail(product)).rating.count).toBe(0);
      await as(admin).post(`/admin/reviews/${NO_SUCH_ID}/hide`).expect(404);
      await as(admin).post(`/admin/reviews/${NO_SUCH_ID}/unhide`).expect(404);
    });

    it('lets the author edit and delete a hidden review without making it public again', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product);
      await as(admin).post(`/admin/reviews/${created.id}/hide`).expect(200);

      await api.patch(`/reviews/${created.id}`).send({ rating: 4 }).expect(200);

      expect((await rowOf(created.id)).status).toBe('HIDDEN');
      expect((await publicList(product)).total).toBe(0);
      expect((await detail(product)).rating.count).toBe(0);
      await api.delete(`/reviews/${created.id}`).expect(204);
      expect(await ratingMismatches(testApp.db.$client)).toEqual([]);
    });

    it('does not let a customer review again while a hidden review exists', async () => {
      const product = await createReviewableProduct(testApp.db);
      const { api } = await customer(product);
      const created = await review(api, product);
      await as(admin).post(`/admin/reviews/${created.id}/hide`).expect(200);

      await api.post(`/products/${product.slug}/reviews`).send(valid).expect(409);
      expect(
        (await api.get(`/products/${product.slug}/reviews/eligibility`).expect(200)).body,
      ).toMatchObject({
        reason: 'ALREADY_REVIEWED',
      });
    });
  });
});
