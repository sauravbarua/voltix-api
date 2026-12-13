import { addCartItemBodySchema } from './add-cart-item.body';
import { cartItemParamsSchema } from './cart-item.params';
import { updateCartItemBodySchema } from './update-cart-item.body';

const variantId = 'b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90';

describe('add to cart body', () => {
  it('defaults the quantity to 1 and ignores a price or any other field', () => {
    expect(addCartItemBodySchema.parse({ variantId, priceCents: 1 })).toEqual({
      variantId,
      quantity: 1,
    });
  });

  it.each([0, 11, 1.5, -1, '2'])('rejects the quantity %j', (quantity) => {
    expect(addCartItemBodySchema.safeParse({ variantId, quantity }).success).toBe(false);
  });

  it.each([1, 10])('accepts the quantity %j', (quantity) => {
    expect(addCartItemBodySchema.parse({ variantId, quantity }).quantity).toBe(quantity);
  });

  it.each([undefined, 'not-a-uuid', 123])('rejects the variant id %j', (value) => {
    expect(addCartItemBodySchema.safeParse({ variantId: value }).success).toBe(false);
  });
});

describe('update cart item body and params', () => {
  it('needs a quantity from 1 to 10', () => {
    expect(updateCartItemBodySchema.safeParse({}).success).toBe(false);
    expect(updateCartItemBodySchema.safeParse({ quantity: 0 }).success).toBe(false);
    expect(updateCartItemBodySchema.safeParse({ quantity: 11 }).success).toBe(false);
    expect(updateCartItemBodySchema.parse({ quantity: 10 })).toEqual({ quantity: 10 });
  });

  it('needs a uuid for the line', () => {
    expect(cartItemParamsSchema.safeParse({ id: 'x' }).success).toBe(false);
    expect(cartItemParamsSchema.parse({ id: variantId })).toEqual({ id: variantId });
  });
});
