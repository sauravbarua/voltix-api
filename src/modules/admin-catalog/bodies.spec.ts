import { createAttributeSchema } from './attribute.body';
import { createBrandSchema, updateBrandSchema } from './brand.body';
import { createProductSchema, createVariantSchema, updateVariantSchema } from './product.body';
import { inventoryQuerySchema, stockChangeSchema } from './stock.body';

const variant = { sku: 'VX-1', priceCents: 1000 };
const product = {
  brandId: '0b0f6e2a-4a5c-4c43-8d1e-2f6d1d5a9b11',
  categoryId: '1b0f6e2a-4a5c-4c43-8d1e-2f6d1d5a9b11',
  name: 'Casque',
  shortDescription: 'Un casque',
  description: 'Un casque, en plus long.',
  variants: [variant],
};

describe('admin catalog bodies', () => {
  it('defaults a new product to DRAFT, with no specs and a variant without stock', () => {
    const parsed = createProductSchema.parse(product);
    expect(parsed).toMatchObject({ status: 'DRAFT', specs: {} });
    expect(parsed.variants[0]).toMatchObject({
      stock: 0,
      isActive: true,
      attributes: {},
      swatches: {},
    });
  });

  it.each([
    ['no variant', { variants: [] }],
    ['a bad slug', { slug: 'Not A Slug' }],
    ['an unknown status', { status: 'PUBLISHED' }],
    ['a price of zero', { variants: [{ ...variant, priceCents: 0 }] }],
    ['a fractional price', { variants: [{ ...variant, priceCents: 10.5 }] }],
    ['a compare-at below the price', { variants: [{ ...variant, compareAtPriceCents: 900 }] }],
    ['a bad EAN', { variants: [{ ...variant, ean: '123' }] }],
    ['a bad swatch', { variants: [{ ...variant, swatches: { color: 'black' } }] }],
    ['a negative opening stock', { variants: [{ ...variant, stock: -1 }] }],
  ])('refuses a product with %s', (_name, change) => {
    expect(createProductSchema.safeParse({ ...product, ...change }).success).toBe(false);
  });

  it('keeps the compare-at rule on a variant patch, and refuses an empty patch', () => {
    expect(
      updateVariantSchema.safeParse({ priceCents: 1000, compareAtPriceCents: 1000 }).success,
    ).toBe(false);
    expect(updateVariantSchema.safeParse({ compareAtPriceCents: null }).success).toBe(true);
    expect(updateVariantSchema.safeParse({}).success).toBe(false);
    expect(createVariantSchema.safeParse({ ...variant, compareAtPriceCents: 1500 }).success).toBe(
      true,
    );
  });

  it('needs enum values for an ENUM attribute, and only for it', () => {
    const base = { key: 'color', label: 'Couleur', scope: 'VARIANT', groupLabel: 'Options' };
    expect(createAttributeSchema.safeParse({ ...base, type: 'ENUM' }).success).toBe(false);
    expect(
      createAttributeSchema.safeParse({ ...base, type: 'ENUM', enumValues: ['Noir', 'Noir'] })
        .success,
    ).toBe(false);
    expect(
      createAttributeSchema.safeParse({ ...base, type: 'TEXT', enumValues: ['Noir'] }).success,
    ).toBe(false);
    expect(
      createAttributeSchema.safeParse({ ...base, type: 'ENUM', enumValues: ['Noir', 'Blanc'] })
        .success,
    ).toBe(true);
    expect(createAttributeSchema.safeParse({ ...base, key: 'Color', type: 'TEXT' }).success).toBe(
      false,
    );
  });

  it('validates the two kinds of stock change', () => {
    expect(stockChangeSchema.safeParse({ type: 'RECEIPT', quantity: 5 }).success).toBe(true);
    expect(stockChangeSchema.safeParse({ type: 'RECEIPT', quantity: 0 }).success).toBe(false);
    expect(
      stockChangeSchema.safeParse({ type: 'ADJUSTMENT', delta: -2, reason: 'Casse' }).success,
    ).toBe(true);
    expect(stockChangeSchema.safeParse({ type: 'ADJUSTMENT', delta: -2 }).success).toBe(false);
    expect(stockChangeSchema.safeParse({ type: 'ADJUSTMENT', delta: 0, reason: 'x' }).success).toBe(
      false,
    );
    expect(stockChangeSchema.safeParse({ type: 'SALE', quantity: 1 }).success).toBe(false);
  });

  it('reads the low-stock flag and the brand patch', () => {
    expect(inventoryQuerySchema.parse({})).toMatchObject({ lowStock: false });
    expect(inventoryQuerySchema.parse({ lowStock: 'true' })).toMatchObject({ lowStock: true });
    expect(updateBrandSchema.safeParse({}).success).toBe(false);
    expect(createBrandSchema.safeParse({ name: '  ' }).success).toBe(false);
  });
});
