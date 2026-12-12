import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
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
import type { ProductCard, ProductDetail } from '../catalog/catalog.types';
import { toImageRef } from '../catalog/image-ref';
import { CategoriesService } from '../categories/categories.service';
import type { CategoryIndex } from '../categories/category-index';
import { ProductCardService } from './product-card.service';
import { buildProductDetail } from './product-detail';

const RELATED_LIMIT = 8;

@Injectable()
export class ProductsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly categories: CategoriesService,
    private readonly cards: ProductCardService,
  ) {}

  async detail(slug: string): Promise<ProductDetail> {
    const { product, brand, index } = await this.findVisible(slug);

    const variants = await this.db
      .select({
        id: productVariants.id,
        sku: productVariants.sku,
        ean: productVariants.ean,
        priceCents: productVariants.priceCents,
        compareAtPriceCents: productVariants.compareAtPriceCents,
        stockAvailable: productVariants.stockAvailable,
      })
      .from(productVariants)
      .where(and(eq(productVariants.productId, product.id), eq(productVariants.isActive, true)))
      .orderBy(asc(productVariants.position));
    // A product nobody can buy is not shown.
    if (variants.length === 0) throw AppError.notFound('Product not found');

    const definitionColumns = {
      key: attributeDefinitions.key,
      label: attributeDefinitions.label,
      type: attributeDefinitions.type,
      unit: attributeDefinitions.unit,
      groupLabel: attributeDefinitions.groupLabel,
      position: attributeDefinitions.position,
    };
    const [images, specs, variantValues] = await Promise.all([
      this.db
        .select({
          id: productImages.id,
          variantId: productImages.variantId,
          publicId: productImages.publicId,
          alt: productImages.alt,
        })
        .from(productImages)
        .where(eq(productImages.productId, product.id))
        .orderBy(asc(productImages.position), asc(productImages.id)),
      this.db
        .select({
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
        .where(eq(productAttributeValues.productId, product.id)),
      this.db
        .select({
          variantId: variantAttributeValues.variantId,
          ...definitionColumns,
          valueNumber: variantAttributeValues.valueNumber,
          valueText: variantAttributeValues.valueText,
          valueBoolean: variantAttributeValues.valueBoolean,
          swatchHex: variantAttributeValues.swatchHex,
        })
        .from(variantAttributeValues)
        .innerJoin(
          attributeDefinitions,
          eq(attributeDefinitions.id, variantAttributeValues.attributeDefinitionId),
        )
        .where(
          inArray(
            variantAttributeValues.variantId,
            variants.map((variant) => variant.id),
          ),
        ),
    ]);

    return buildProductDetail({
      product,
      brand: {
        id: brand.id,
        name: brand.name,
        slug: brand.slug,
        logo: toImageRef(brand.logoPublicId, brand.name),
      },
      breadcrumb: index.breadcrumb(product.categoryId),
      variants,
      images,
      specs,
      variantValues,
    });
  }

  /** Same category, closest in price first. */
  async related(slug: string): Promise<{ items: ProductCard[] }> {
    const { product } = await this.findVisible(slug);
    const rows = await this.db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(products.status, 'ACTIVE'),
          eq(products.categoryId, product.categoryId),
          ne(products.id, product.id),
        ),
      )
      .orderBy(
        asc(sql`abs(${products.minPriceCents} - ${product.minPriceCents})`),
        asc(products.id),
      )
      .limit(RELATED_LIMIT);
    return { items: await this.cards.byIds(rows.map((row) => row.id)) };
  }

  private async findVisible(slug: string): Promise<{
    product: typeof products.$inferSelect;
    brand: typeof brands.$inferSelect;
    index: CategoryIndex;
  }> {
    const [index, [row]] = await Promise.all([
      this.categories.loadIndex(),
      this.db
        .select({ product: products, brand: brands })
        .from(products)
        .innerJoin(brands, eq(brands.id, products.brandId))
        .where(and(eq(products.slug, slug), eq(products.status, 'ACTIVE')))
        .limit(1),
    ]);
    if (!row || !index.isVisible(row.product.categoryId)) {
      throw AppError.notFound('Product not found');
    }
    return { ...row, index };
  }
}
