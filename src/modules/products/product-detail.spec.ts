import {
  buildProductDetail,
  type DetailInput,
  type SpecRow,
  type VariantValueRow,
} from './product-detail';

const definition = (key: string, position: number, overrides: Partial<SpecRow> = {}) => ({
  key,
  label: key,
  type: 'ENUM' as const,
  unit: null,
  groupLabel: 'Design',
  position,
  valueNumber: null,
  valueText: null,
  valueBoolean: null,
  ...overrides,
});

const color = (variantId: string, value: string, swatchHex: string): VariantValueRow => ({
  ...definition('color', 0),
  variantId,
  valueText: value,
  swatchHex,
});
const storage = (variantId: string, value: number): VariantValueRow => ({
  ...definition('storage', 1, { type: 'NUMBER', unit: 'Go' }),
  variantId,
  valueNumber: value,
  swatchHex: null,
});

const variant = (id: string, priceCents: number, stockAvailable: number) => ({
  id,
  sku: `SKU-${id}`,
  ean: null,
  priceCents,
  compareAtPriceCents: null,
  stockAvailable,
});

const input: DetailInput = {
  product: {
    id: 'p1',
    slug: 'iphone',
    name: 'iPhone',
    shortDescription: 'Un téléphone.',
    description: 'Un téléphone.\n\nDétails.',
    ratingAverage: 4.5,
    ratingCount: 2,
    rating1Count: 0,
    rating2Count: 0,
    rating3Count: 0,
    rating4Count: 1,
    rating5Count: 1,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
  },
  brand: { id: 'b1', name: 'Apple', slug: 'apple', logo: null },
  breadcrumb: [
    { id: 'c0', name: 'Smartphones', slug: 'smartphones' },
    { id: 'c1', name: 'iPhone', slug: 'iphone' },
  ],
  variants: [variant('v1', 100000, 0), variant('v2', 100000, 3), variant('v3', 120000, 20)],
  images: [
    { id: 'i1', variantId: null, publicId: 'a', alt: 'général' },
    { id: 'i2', variantId: 'v2', publicId: 'b', alt: 'bleu' },
  ],
  specs: [
    {
      ...definition('screen', 1, { groupLabel: 'Écran', type: 'NUMBER', unit: 'pouces' }),
      valueNumber: 6.9,
    },
    { ...definition('panel', 0, { groupLabel: 'Écran' }), valueText: 'OLED' },
    { ...definition('chip', 2, { groupLabel: 'Performances', type: 'TEXT' }), valueText: 'A19' },
  ],
  variantValues: [
    storage('v3', 512),
    color('v3', 'Bleu', '#3b5b92'),
    storage('v1', 256),
    color('v1', 'Noir', '#1c1c1e'),
    storage('v2', 256),
    color('v2', 'Bleu', '#3b5b92'),
  ],
};

describe('buildProductDetail', () => {
  const detail = buildProductDetail(input);

  it('builds axes in definition order with sorted numeric values', () => {
    expect(detail.axes.map((axis) => axis.key)).toEqual(['color', 'storage']);
    expect(detail.axes[0].values).toEqual([
      { value: 'Noir', label: 'Noir', swatchHex: '#1c1c1e' },
      { value: 'Bleu', label: 'Bleu', swatchHex: '#3b5b92' },
    ]);
    expect(detail.axes[1].values.map((value) => value.value)).toEqual(['256', '512']);
    expect(detail.axes[1].values[0].label).toBe('256 Go');
  });

  it('maps each variant to its attribute values and availability', () => {
    expect(detail.variants[1].attributes).toEqual({ color: 'Bleu', storage: '256' });
    expect(detail.variants[0].availability).toBe('OUT_OF_STOCK');
    expect(detail.variants[1]).toMatchObject({ availability: 'LOW_STOCK', lowStockQuantity: 3 });
  });

  it('defaults to the first variant that is in stock', () => {
    expect(detail.defaultVariantId).toBe('v2');
  });

  it('gives a variant its own images, or the product images when it has none', () => {
    expect(detail.variants[0].imageIds).toEqual(['i1']);
    expect(detail.variants[1].imageIds).toEqual(['i2']);
    expect(detail.images[0].variantIds).toEqual([]);
    expect(detail.images[1].variantIds).toEqual(['v2']);
  });

  it('groups specs by section in order', () => {
    expect(detail.specGroups).toEqual([
      {
        label: 'Écran',
        items: [
          { label: 'panel', value: 'OLED', unit: null },
          { label: 'screen', value: '6,9', unit: 'pouces' },
        ],
      },
      { label: 'Performances', items: [{ label: 'chip', value: 'A19', unit: null }] },
    ]);
  });

  it('exposes the category, rating distribution and seo block', () => {
    expect(detail.category.slug).toBe('iphone');
    expect(detail.rating.distribution['5']).toBe(1);
    expect(detail.seo.title).toBe('iPhone | Voltix');
    expect(detail.updatedAt).toBe('2026-12-01T00:00:00.000Z');
  });
});
