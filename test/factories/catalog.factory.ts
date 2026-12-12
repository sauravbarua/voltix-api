import type { Database } from '../../src/database/database.type';
import {
  brands,
  categories,
  productVariants,
  products,
  stockMovements,
} from '../../src/database/schema';
import { unique } from './unique';

export type VariantRow = typeof productVariants.$inferSelect;

export interface VariantOptions {
  /** Reuse a product; by default a new product with its own brand and category is created. */
  productId?: string;
  /** Opening stock, written as a RECEIPT movement like the seed does. */
  stock?: number;
  isActive?: boolean;
  priceCents?: number;
}

export async function createProductId(db: Database): Promise<string> {
  const [brand] = await db
    .insert(brands)
    .values({ name: unique('Brand'), slug: unique('brand') })
    .returning({ id: brands.id });
  const [category] = await db
    .insert(categories)
    .values({ name: unique('Category'), slug: unique('category') })
    .returning({ id: categories.id });
  const name = unique('Product');
  const [product] = await db
    .insert(products)
    .values({
      brandId: brand.id,
      categoryId: category.id,
      name,
      slug: name.toLowerCase(),
      shortDescription: 'Factory product',
      description: 'Factory product',
      status: 'ACTIVE',
      searchText: name,
      publishedAt: new Date(),
    })
    .returning({ id: products.id });
  return product.id;
}

/** A variant whose stock and ledger agree: the opening stock is a RECEIPT movement. */
export async function createVariant(
  db: Database,
  options: VariantOptions = {},
): Promise<VariantRow> {
  const { stock = 10, isActive = true, priceCents = 1000 } = options;
  const productId = options.productId ?? (await createProductId(db));
  const [variant] = await db
    .insert(productVariants)
    .values({
      productId,
      sku: unique('SKU').toUpperCase(),
      priceCents,
      stockAvailable: stock,
      isActive,
    })
    .returning();
  if (stock > 0) {
    await db
      .insert(stockMovements)
      .values({ variantId: variant.id, delta: stock, type: 'RECEIPT' });
  }
  return variant;
}
