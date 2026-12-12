import { slugify } from '../../common/text/slugify';
import { seedAttributes } from './data/attributes';
import { seedBrands } from './data/brands';
import { seedCategories } from './data/categories';
import { seedProducts } from './data/products';

const leaves = seedCategories.flatMap((category) => category.children.map((child) => child.slug));

describe('seed data', () => {
  it('has unique product slugs', () => {
    const slugs = seedProducts.map((product) => slugify(product.name));

    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('puts every product in a leaf category under a known brand', () => {
    for (const product of seedProducts) {
      expect(leaves, product.name).toContain(product.category);
      expect(seedBrands, product.name).toContain(product.brand);
    }
  });

  it('gives every leaf category at least one product', () => {
    const used = new Set(seedProducts.map((product) => product.category));

    expect(leaves.filter((leaf) => !used.has(leaf))).toEqual([]);
  });

  it('uses only defined attributes, with the right scope and type', () => {
    for (const product of seedProducts) {
      const entries = [
        ...Object.entries(product.specs).map((entry) => ['PRODUCT', ...entry] as const),
        ...product.variants.flatMap((item) =>
          Object.entries(item.options).map((entry) => ['VARIANT', ...entry] as const),
        ),
      ];
      for (const [scope, key, value] of entries) {
        const definition = seedAttributes[product.category].find((item) => item.key === key);
        const label = `${product.name}: ${key}`;

        expect(definition?.scope, label).toBe(scope);
        const jsType = { NUMBER: 'number', TEXT: 'string', ENUM: 'string', BOOLEAN: 'boolean' };
        expect(typeof value, label).toBe(jsType[definition!.type]);
        if (definition!.type === 'ENUM') expect(definition!.values, label).toContain(value);
      }
    }
  });

  it('keeps variant axes identical and combinations unique per product', () => {
    for (const product of seedProducts) {
      const axes = product.variants.map((item) => Object.keys(item.options).sort().join());
      const combos = product.variants.map((item) =>
        JSON.stringify(Object.entries(item.options).sort()),
      );

      expect(new Set(axes).size, product.name).toBe(1);
      expect(new Set(combos).size, product.name).toBe(combos.length);
      if (axes[0] === '') expect(product.variants, product.name).toHaveLength(1);
    }
  });

  it('has 1 to 4 variants with valid prices and stock', () => {
    for (const product of seedProducts) {
      expect(product.variants.length, product.name).toBeGreaterThanOrEqual(1);
      expect(product.variants.length, product.name).toBeLessThanOrEqual(4);
      for (const item of product.variants) {
        expect(Number.isInteger(item.priceCents) && item.priceCents > 0, product.name).toBe(true);
        expect(Number.isInteger(item.stock) && item.stock >= 0, product.name).toBe(true);
        if (item.compareAtCents !== undefined) {
          expect(item.compareAtCents, product.name).toBeGreaterThan(item.priceCents);
        }
      }
    }
  });
});
