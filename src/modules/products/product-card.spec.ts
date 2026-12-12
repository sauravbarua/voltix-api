import {
  buildKeySpecs,
  buildProductCard,
  type CardInput,
  type HighlightValue,
} from './product-card';

const now = new Date('2026-12-12T10:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

const input = (overrides: Partial<CardInput> = {}): CardInput => ({
  product: {
    id: 'p1',
    slug: 'galaxy-s25',
    name: 'Galaxy S25',
    minPriceCents: 79900,
    ratingAverage: null,
    ratingCount: 0,
    publishedAt: daysAgo(90),
  },
  brand: { id: 'b1', name: 'Samsung', slug: 'samsung' },
  image: null,
  variants: [
    { priceCents: 85900, compareAtPriceCents: null, stockAvailable: 14 },
    { priceCents: 79900, compareAtPriceCents: 89900, stockAvailable: 0 },
  ],
  highlights: [],
  ...overrides,
});

const highlight = (overrides: Partial<HighlightValue>): HighlightValue => ({
  definitionId: 'd1',
  position: 0,
  label: 'Stockage',
  type: 'NUMBER',
  unit: 'Go',
  raw: '128',
  ...overrides,
});

describe('buildProductCard', () => {
  it('prices from the cheapest variant and carries its compare-at price', () => {
    const card = buildProductCard(input(), now);

    expect(card.priceFromCents).toBe(79900);
    expect(card.compareAtFromCents).toBe(89900);
    expect(card.hasMultiplePrices).toBe(true);
    expect(card.badges).toEqual(['SALE']);
  });

  it('is available when any variant has stock', () => {
    expect(buildProductCard(input(), now).availability).toBe('IN_STOCK');
  });

  it('marks recently published products as new', () => {
    const card = buildProductCard(
      input({ product: { ...input().product, publishedAt: daysAgo(3) } }),
      now,
    );

    expect(card.badges).toEqual(['SALE', 'NEW']);
  });

  it('falls back to the denormalized price and is out of stock without variants', () => {
    const card = buildProductCard(input({ variants: [] }), now);

    expect(card.priceFromCents).toBe(79900);
    expect(card.availability).toBe('OUT_OF_STOCK');
    expect(card.hasMultiplePrices).toBe(false);
  });
});

describe('buildKeySpecs', () => {
  it('joins the distinct values of a variant attribute in numeric order', () => {
    const specs = buildKeySpecs([
      highlight({ raw: '512' }),
      highlight({ raw: '256' }),
      highlight({ raw: '256' }),
    ]);

    expect(specs).toEqual([{ label: 'Stockage', value: '256 / 512 Go' }]);
  });

  it('keeps at most three specs, ordered by definition position', () => {
    const specs = buildKeySpecs(
      [3, 1, 2, 0].map((position) =>
        highlight({ definitionId: `d${position}`, position, label: `L${position}`, raw: '1' }),
      ),
    );

    expect(specs.map((spec) => spec.label)).toEqual(['L0', 'L1', 'L2']);
  });

  it('formats booleans and decimals for display', () => {
    const specs = buildKeySpecs([
      highlight({ definitionId: 'a', label: '5G', type: 'BOOLEAN', unit: null, raw: 'true' }),
      highlight({ definitionId: 'b', position: 1, label: 'Écran', unit: 'pouces', raw: '6.9' }),
    ]);

    expect(specs).toEqual([
      { label: '5G', value: 'Oui' },
      { label: 'Écran', value: '6,9 pouces' },
    ]);
  });
});
