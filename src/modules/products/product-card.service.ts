import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { groupBy } from '../../common/collections/group-by';
import type { Database } from '../../database/database.type';
import {
  attributeDefinitions,
  brands,
  productAttributeValues,
  productImages,
  productVariants,
  products,
  variantAttributeValues,
} from '../../database/schema';
import type { ImageRef, ProductCard } from '../catalog/catalog.types';
import { rawValue } from '../catalog/spec-format';
import { buildProductCard, type HighlightValue } from './product-card';

const definitionColumns = {
  definitionId: attributeDefinitions.id,
  position: attributeDefinitions.position,
  label: attributeDefinitions.label,
  type: attributeDefinitions.type,
  unit: attributeDefinitions.unit,
};

@Injectable()
export class ProductCardService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Cards in the order of `ids`. Products that are not ACTIVE are skipped. */
  async byIds(ids: string[]): Promise<ProductCard[]> {
    if (ids.length === 0) return [];

    const [productRows, variantRows, imageRows, productValues, variantValues] = await Promise.all([
      this.db
        .select({
          product: products,
          brand: { id: brands.id, name: brands.name, slug: brands.slug },
        })
        .from(products)
        .innerJoin(brands, eq(brands.id, products.brandId))
        .where(and(inArray(products.id, ids), eq(products.status, 'ACTIVE'))),
      this.db
        .select({
          productId: productVariants.productId,
          priceCents: productVariants.priceCents,
          compareAtPriceCents: productVariants.compareAtPriceCents,
          stockAvailable: productVariants.stockAvailable,
        })
        .from(productVariants)
        .where(and(inArray(productVariants.productId, ids), eq(productVariants.isActive, true)))
        .orderBy(asc(productVariants.position)),
      this.db
        .select({
          productId: productImages.productId,
          publicId: productImages.publicId,
          alt: productImages.alt,
        })
        .from(productImages)
        .where(inArray(productImages.productId, ids))
        .orderBy(asc(productImages.position), asc(productImages.id)),
      this.db
        .select({
          productId: productAttributeValues.productId,
          ...definitionColumns,
          valueNumber: productAttributeValues.valueNumber,
          valueText: productAttributeValues.valueText,
          valueBoolean: productAttributeValues.valueBoolean,
        })
        .from(productAttributeValues)
        .innerJoin(
          attributeDefinitions,
          eq(attributeDefinitions.id, productAttributeValues.attributeDefinitionId),
        )
        .where(
          and(
            inArray(productAttributeValues.productId, ids),
            eq(attributeDefinitions.isHighlight, true),
          ),
        ),
      this.db
        .select({
          productId: productVariants.productId,
          ...definitionColumns,
          valueNumber: variantAttributeValues.valueNumber,
          valueText: variantAttributeValues.valueText,
          valueBoolean: variantAttributeValues.valueBoolean,
        })
        .from(variantAttributeValues)
        .innerJoin(productVariants, eq(productVariants.id, variantAttributeValues.variantId))
        .innerJoin(
          attributeDefinitions,
          eq(attributeDefinitions.id, variantAttributeValues.attributeDefinitionId),
        )
        .where(
          and(
            inArray(productVariants.productId, ids),
            eq(productVariants.isActive, true),
            eq(attributeDefinitions.isHighlight, true),
          ),
        )
        .orderBy(asc(productVariants.position)),
    ]);

    const productsById = new Map(productRows.map((row) => [row.product.id, row]));
    const variantsByProduct = groupBy(variantRows, (row) => row.productId);
    const highlightsByProduct = groupBy(
      [...productValues, ...variantValues],
      (row) => row.productId,
    );
    const imageByProduct = new Map<string, ImageRef>();
    for (const image of imageRows) {
      if (!imageByProduct.has(image.productId)) {
        imageByProduct.set(image.productId, { publicId: image.publicId, alt: image.alt });
      }
    }

    const now = new Date();
    return ids.flatMap((id) => {
      const row = productsById.get(id);
      if (!row) return [];
      const highlights: HighlightValue[] = (highlightsByProduct.get(id) ?? []).map((value) => ({
        definitionId: value.definitionId,
        position: value.position,
        label: value.label,
        type: value.type,
        unit: value.unit,
        raw: rawValue(value),
      }));
      return [
        buildProductCard(
          {
            product: row.product,
            brand: row.brand,
            image: imageByProduct.get(id) ?? null,
            variants: variantsByProduct.get(id) ?? [],
            highlights,
          },
          now,
        ),
      ];
    });
  }
}
