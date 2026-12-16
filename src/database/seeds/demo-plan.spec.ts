import { demoReview, planDemoOrders, productIndex, REVIEWS_PER_CUSTOMER } from './demo-plan';

describe('planDemoOrders', () => {
  const plan = planDemoOrders(5);

  it('gives every customer the same seven orders, with every status', () => {
    expect(plan).toHaveLength(35);
    expect(new Set(plan.map((order) => order.status))).toEqual(
      new Set(['DELIVERED', 'SHIPPED', 'PAID', 'CANCELLED', 'EXPIRED']),
    );
    expect(plan.filter((order) => order.customer === 2).map((order) => order.status)).toEqual([
      'DELIVERED',
      'DELIVERED',
      'DELIVERED',
      'SHIPPED',
      'PAID',
      'CANCELLED',
      'EXPIRED',
    ]);
  });

  it('has unique idempotency keys, so a second run finds the same orders', () => {
    expect(new Set(plan.map((order) => order.key)).size).toBe(plan.length);
    expect(planDemoOrders(5)).toEqual(plan);
  });

  it('gives a customer fourteen different products, whatever the size of the catalog', () => {
    for (const count of [14, 49, 54, 56, 60, 63, 91]) {
      for (let customer = 0; customer < 5; customer += 1) {
        const slots = plan
          .filter((order) => order.customer === customer)
          .flatMap((order) => order.slots);
        expect(new Set(slots.map((slot) => productIndex(customer, slot, count))).size).toBe(14);
      }
    }
  });
});

describe('demoReview', () => {
  const reviews = Array.from({ length: 5 * REVIEWS_PER_CUSTOMER }, (_, index) => demoReview(index));

  it('makes forty reviews that fit the review limits', () => {
    expect(reviews).toHaveLength(40);
    for (const review of reviews) {
      expect(review.rating).toBeGreaterThanOrEqual(1);
      expect(review.rating).toBeLessThanOrEqual(5);
      expect(review.title.length).toBeLessThanOrEqual(100);
      expect(review.body.length).toBeLessThanOrEqual(2000);
    }
  });

  it('uses every rating from 1 to 5 and hides exactly two low ones', () => {
    expect(new Set(reviews.map((review) => review.rating))).toEqual(new Set([1, 2, 3, 4, 5]));
    const hidden = reviews.filter((review) => review.hidden);
    expect(hidden.map((review) => review.rating)).toEqual([1, 2]);
  });

  it('is deterministic', () => {
    expect(demoReview(12)).toEqual(demoReview(12));
  });
});
