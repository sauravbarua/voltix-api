import { slugify } from '../../common/text/slugify';
import {
  attributeDefinitions,
  brands,
  categories,
  productAttributeValues,
  productVariants,
  products,
  stockMovements,
  variantAttributeValues,
} from '../schema';
import { seedProducts } from './data/products';
import type { SpecValue } from './data/seed.types';
import { swatches } from './data/swatches';
import type { SeedTransaction } from './seed-reference';

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

const valueColumns = (value: SpecValue) => ({
  valueNumber: typeof value === 'number' ? value : null,
  valueText: typeof value === 'string' ? value : null,
  valueBoolean: typeof value === 'boolean' ? value : null,
});

/** Inserts the products whose slug does not exist yet and returns how many were added. */
export async function seedCatalogProducts(tx: SeedTransaction): Promise<number> {
  const brandIds = new Map((await tx.select().from(brands)).map((brand) => [brand.name, brand.id]));
  const categoryBySlug = new Map(
    (await tx.select().from(categories)).map((category) => [category.slug, category]),
  );
  const definitionIds = new Map(
    (await tx.select().from(attributeDefinitions)).map((definition) => [
      `${definition.categoryId}:${definition.key}`,
      definition.id,
    ]),
  );
  const existing = new Set(
    (await tx.select({ slug: products.slug }).from(products)).map((product) => product.slug),
  );

  let added = 0;
  for (const [index, seed] of seedProducts.entries()) {
    const slug = slugify(seed.name);
    if (existing.has(slug)) continue;

    const category = categoryBySlug.get(seed.category)!;
    const definitionId = (key: string) => definitionIds.get(`${category.id}:${key}`)!;
    const compareAt = seed.variants.flatMap((item) => item.compareAtCents ?? []);

    const [{ id: productId }] = await tx
      .insert(products)
      .values({
        brandId: brandIds.get(seed.brand)!,
        categoryId: category.id,
        name: seed.name,
        slug,
        shortDescription: seed.summary,
        description: `${seed.summary}\n\nFiche de démonstration : prix et caractéristiques indicatifs. Voltix est un projet de portfolio sans affiliation avec ${seed.brand}.`,
        status: 'ACTIVE',
        minPriceCents: Math.min(...seed.variants.map((item) => item.priceCents)),
        maxCompareAtCents: compareAt.length > 0 ? Math.max(...compareAt) : null,
        searchText: [seed.name, seed.brand, category.name, seed.summary].join(' '),
        publishedAt: new Date(Date.now() - index * TWO_DAYS_MS),
      })
      .returning({ id: products.id });

    const specs = Object.entries(seed.specs).map(([key, value]) => ({
      productId,
      attributeDefinitionId: definitionId(key),
      ...valueColumns(value),
    }));
    if (specs.length > 0) await tx.insert(productAttributeValues).values(specs);

    for (const [position, item] of seed.variants.entries()) {
      const [{ id: variantId }] = await tx
        .insert(productVariants)
        .values({
          productId,
          sku: `VX-${slug}-${position + 1}`.toUpperCase(),
          priceCents: item.priceCents,
          compareAtPriceCents: item.compareAtCents,
          stockAvailable: item.stock,
          position,
        })
        .returning({ id: productVariants.id });

      const options = Object.entries(item.options).map(([key, value]) => ({
        variantId,
        attributeDefinitionId: definitionId(key),
        ...valueColumns(value),
        swatchHex: key === 'color' ? swatches[String(value)] : null,
      }));
      if (options.length > 0) await tx.insert(variantAttributeValues).values(options);

      // Same transaction as the stock value, so the ledger invariant holds from the start.
      if (item.stock > 0) {
        await tx
          .insert(stockMovements)
          .values({ variantId, delta: item.stock, type: 'RECEIPT', reason: 'Stock initial' });
      }
    }
    added += 1;
  }
  return added;
}
