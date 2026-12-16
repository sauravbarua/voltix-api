import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq, inArray } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import {
  attributeDefinitions,
  brands,
  categories,
  productAttributeValues,
  productImages,
  productVariants,
  products,
  variantAttributeValues,
} from '../../database/schema';
import type { AdminProduct, AttributeValue } from './admin-catalog.types';

const typedValue = (row: {
  valueNumber: number | null;
  valueText: string | null;
  valueBoolean: boolean | null;
}): AttributeValue => row.valueNumber ?? row.valueBoolean ?? row.valueText ?? '';

/** Reads one product the way the admin sees it: drafts and archived products included. */
@Injectable()
export class AdminProductReader {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async get(productId: string): Promise<AdminProduct> {
    const [row] = await this.db
      .select({
        product: products,
        brand: { id: brands.id, name: brands.name, slug: brands.slug },
        category: { id: categories.id, name: categories.name, slug: categories.slug },
      })
      .from(products)
      .innerJoin(brands, eq(brands.id, products.brandId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(eq(products.id, productId));
    if (!row) throw AppError.notFound('Product not found');

    const [variants, images, specRows] = await Promise.all([
      this.db
        .select()
        .from(productVariants)
        .where(eq(productVariants.productId, productId))
        .orderBy(
          asc(productVariants.position),
          asc(productVariants.createdAt),
          asc(productVariants.id),
        ),
      this.db
        .select()
        .from(productImages)
        .where(eq(productImages.productId, productId))
        .orderBy(asc(productImages.position), asc(productImages.createdAt), asc(productImages.id)),
      this.db
        .select({ key: attributeDefinitions.key, values: productAttributeValues })
        .from(productAttributeValues)
        .innerJoin(
          attributeDefinitions,
          eq(attributeDefinitions.id, productAttributeValues.attributeDefinitionId),
        )
        .where(eq(productAttributeValues.productId, productId))
        .orderBy(asc(attributeDefinitions.position)),
    ]);
    const variantIds = variants.map((variant) => variant.id);
    const axisRows =
      variantIds.length === 0
        ? []
        : await this.db
            .select({ key: attributeDefinitions.key, values: variantAttributeValues })
            .from(variantAttributeValues)
            .innerJoin(
              attributeDefinitions,
              eq(attributeDefinitions.id, variantAttributeValues.attributeDefinitionId),
            )
            .where(inArray(variantAttributeValues.variantId, variantIds))
            .orderBy(asc(attributeDefinitions.position));

    const { product } = row;
    return {
      id: product.id,
      slug: product.slug,
      name: product.name,
      status: product.status,
      brand: row.brand,
      category: row.category,
      shortDescription: product.shortDescription,
      description: product.description,
      specs: Object.fromEntries(specRows.map((spec) => [spec.key, typedValue(spec.values)])),
      variants: variants.map((variant) => {
        const own = axisRows.filter((axis) => axis.values.variantId === variant.id);
        return {
          id: variant.id,
          sku: variant.sku,
          ean: variant.ean,
          priceCents: variant.priceCents,
          compareAtPriceCents: variant.compareAtPriceCents,
          stockAvailable: variant.stockAvailable,
          isActive: variant.isActive,
          position: variant.position,
          attributes: Object.fromEntries(own.map((axis) => [axis.key, typedValue(axis.values)])),
          swatches: Object.fromEntries(
            own.flatMap((axis) =>
              axis.values.swatchHex ? [[axis.key, axis.values.swatchHex]] : [],
            ),
          ),
        };
      }),
      images: images.map((image) => ({
        id: image.id,
        publicId: image.publicId,
        alt: image.alt,
        position: image.position,
        variantId: image.variantId,
      })),
      publishedAt: product.publishedAt?.toISOString() ?? null,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
    };
  }
}
