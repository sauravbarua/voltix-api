import { buildCart, type CartLineRow, type LineImageRow } from './cart-lines';

const shipping = { shippingFeeCents: 490, freeShippingThresholdCents: 5000 };

const row = (overrides: Partial<CartLineRow> = {}): CartLineRow => ({
  id: 'line-1',
  quantity: 2,
  priceAtAddCents: 1000,
  variantId: 'variant-1',
  sku: 'SKU-1',
  priceCents: 1000,
  compareAtPriceCents: null,
  stockAvailable: 50,
  productId: 'product-1',
  productName: 'Phone',
  productSlug: 'phone',
  sellable: true,
  ...overrides,
});

const build = (
  rows: CartLineRow[],
  images: LineImageRow[] = [],
  labels = new Map<string, string>(),
) => buildCart({ id: 'cart-1', rows, images, labels, shipping });

describe('buildCart', () => {
  it('prices a plain line from the current price and adds the totals', () => {
    const cart = build([row()], [], new Map([['variant-1', '256 Go · Noir']]));

    expect(cart.id).toBe('cart-1');
    expect(cart.itemCount).toBe(2);
    expect(cart.lines).toEqual([
      {
        id: 'line-1',
        variantId: 'variant-1',
        productId: 'product-1',
        productName: 'Phone',
        productSlug: 'phone',
        variantLabel: '256 Go · Noir',
        sku: 'SKU-1',
        image: null,
        unitPriceCents: 1000,
        compareAtPriceCents: null,
        priceChanged: false,
        quantity: 2,
        lineTotalCents: 2000,
        availability: 'IN_STOCK',
        availableQuantity: null,
        issue: null,
      },
    ]);
    expect(cart.totals).toMatchObject({
      subtotalCents: 2000,
      shippingCents: 490,
      totalCents: 2490,
    });
  });

  it('flags a price that moved since the line was added, and bills the new price', () => {
    const [line] = build([row({ priceCents: 1200, priceAtAddCents: 1000 })]).lines;

    expect(line).toMatchObject({ priceChanged: true, unitPriceCents: 1200, lineTotalCents: 2400 });
  });

  it('reports a quantity above the stock, with what is left', () => {
    const cart = build([row({ quantity: 6, stockAvailable: 4 })]);

    expect(cart.lines[0]).toMatchObject({
      issue: 'QUANTITY_EXCEEDS_STOCK',
      availability: 'LOW_STOCK',
      availableQuantity: 4,
    });
    expect(cart.totals.subtotalCents).toBe(6000); // still counted: checkout refuses until it is fixed
  });

  it('reports an out-of-stock line as exceeding the stock with 0 left', () => {
    expect(build([row({ stockAvailable: 0 })]).lines[0]).toMatchObject({
      issue: 'QUANTITY_EXCEEDS_STOCK',
      availability: 'OUT_OF_STOCK',
      availableQuantity: 0,
    });
  });

  it('shows the remaining stock of a low-stock line that is still fine', () => {
    expect(build([row({ quantity: 2, stockAvailable: 3 })]).lines[0]).toMatchObject({
      issue: null,
      availability: 'LOW_STOCK',
      availableQuantity: 3,
    });
  });

  it('lists an unavailable line but leaves it out of the totals', () => {
    const cart = build([
      row({ id: 'a', sellable: false, quantity: 3, priceCents: 5000 }),
      row({ id: 'b', variantId: 'variant-2' }),
    ]);

    expect(cart.lines[0]).toMatchObject({
      issue: 'UNAVAILABLE',
      availability: 'OUT_OF_STOCK',
      availableQuantity: null,
    });
    expect(cart.itemCount).toBe(5);
    expect(cart.totals.subtotalCents).toBe(2000);
  });

  it('uses the variant image first, then the first image of the product', () => {
    const images: LineImageRow[] = [
      { productId: 'product-1', variantId: null, publicId: 'product-shot', alt: 'Phone' },
      {
        productId: 'product-1',
        variantId: 'variant-1',
        publicId: 'variant-shot',
        alt: 'Phone noir',
      },
      { productId: 'product-2', variantId: 'variant-1', publicId: 'other-product', alt: 'Other' },
    ];

    expect(build([row()], images).lines[0].image).toEqual({
      publicId: 'variant-shot',
      alt: 'Phone noir',
    });
    expect(build([row({ variantId: 'variant-9' })], images).lines[0].image).toEqual({
      publicId: 'product-shot',
      alt: 'Phone',
    });
    expect(build([row({ productId: 'product-3' })], images).lines[0].image).toBeNull();
  });

  it('builds an empty cart', () => {
    const cart = build([]);

    expect(cart).toMatchObject({ lines: [], itemCount: 0 });
    expect(cart.totals).toMatchObject({
      totalCents: 0,
      shippingCents: 0,
      freeShippingRemainingCents: 5000,
    });
  });
});
