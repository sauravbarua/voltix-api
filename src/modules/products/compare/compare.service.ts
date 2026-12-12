import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { AppError } from '../../../common/errors/app-error';
import type { Database } from '../../../database/database.type';
import {
  attributeDefinitions,
  productAttributeValues,
  productVariants,
  products,
  variantAttributeValues,
} from '../../../database/schema';
import type { CompareResponse } from '../../catalog/catalog.types';
import { rawValue } from '../../catalog/spec-format';
import { CategoriesService } from '../../categories/categories.service';
import { ProductCardService } from '../product-card.service';
import { buildCompareRows, type CompareValue } from './compare-rows';

@Injectable()
export class CompareService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly categories: CategoriesService,
    private readonly cards: ProductCardService,
  ) {}

  /** `slugs` are already de-duplicated and between 2 and 3. */
  async compare(slugs: string[]): Promise<CompareResponse> {
    const [index, rows] = await Promise.all([
      this.categories.loadIndex(),
      this.db
        .select({ id: products.id, slug: products.slug, categoryId: products.categoryId })
        .from(products)
        .where(and(inArray(products.slug, slugs), eq(products.status, 'ACTIVE'))),
    ]);

    const bySlug = new Map(rows.map((row) => [row.slug, row]));
    const found = slugs.map((slug) => bySlug.get(slug));
    const missing = slugs.filter((_, position) => {
      const row = found[position];
      return !row || !index.isVisible(row.categoryId);
    });
    if (missing.length > 0) throw AppError.notFound(`Product not found: ${missing.join(', ')}`);

    const ordered = found.filter((row): row is NonNullable<typeof row> => row !== undefined);
    const categoryId = ordered[0].categoryId;
    if (ordered.some((row) => row.categoryId !== categoryId)) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Products to compare must be in the same category',
      );
    }
    const productIds = ordered.map((row) => row.id);

    const [definitions, productValues, variantValues, cards] = await Promise.all([
      this.db
        .select()
        .from(attributeDefinitions)
        .where(
          and(
            eq(attributeDefinitions.categoryId, categoryId),
            eq(attributeDefinitions.isComparable, true),
          ),
        )
        .orderBy(asc(attributeDefinitions.position)),
      this.db
        .select({
          productId: productAttributeValues.productId,
          definitionId: productAttributeValues.attributeDefinitionId,
          valueNumber: productAttributeValues.valueNumber,
          valueText: productAttributeValues.valueText,
          valueBoolean: productAttributeValues.valueBoolean,
        })
        .from(productAttributeValues)
        .where(inArray(productAttributeValues.productId, productIds)),
      this.db
        .select({
          productId: productVariants.productId,
          definitionId: variantAttributeValues.attributeDefinitionId,
          valueNumber: variantAttributeValues.valueNumber,
          valueText: variantAttributeValues.valueText,
          valueBoolean: variantAttributeValues.valueBoolean,
        })
        .from(variantAttributeValues)
        .innerJoin(productVariants, eq(productVariants.id, variantAttributeValues.variantId))
        .where(
          and(inArray(productVariants.productId, productIds), eq(productVariants.isActive, true)),
        ),
      this.cards.byIds(productIds),
    ]);

    const values: CompareValue[] = [...productValues, ...variantValues].map((row) => ({
      productId: row.productId,
      definitionId: row.definitionId,
      raw: rawValue(row),
    }));

    const trail = index.breadcrumb(categoryId);
    return {
      category: trail[trail.length - 1],
      products: cards,
      rows: buildCompareRows(definitions, productIds, values),
    };
  }
}
