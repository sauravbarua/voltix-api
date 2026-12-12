import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../../../database/database.type';
import { rawQuery } from '../../../database/raw-query';
import { attributeDefinitions, brands } from '../../../database/schema';
import type {
  AttributeFacet,
  FacetValue,
  ListingFacets,
  ProductListing,
} from '../../catalog/catalog.types';
import { CategoriesService } from '../../categories/categories.service';
import type { ListProductsQuery } from '../list-products.query';
import { ProductCardService } from '../product-card.service';
import { buildAppliedFilters } from './applied-filters';
import { parseAttrParams } from './attr-params';
import { type AttributeValueCount, buildRangeFacet, buildValueFacets } from './facet-values';
import { type AttrFilter, type ListingFilters, resolveAttrFilters } from './listing-filters';
import {
  buildAttributeFacetQuery,
  buildBrandFacetQuery,
  buildCountQuery,
  buildIdsQuery,
  buildPriceFacetQuery,
  buildRatingFacetQuery,
  buildStockFacetQuery,
  type ListingSortKey,
  RATING_STEPS,
} from './listing-sql';

type BrandRow = { id: string; slug: string; name: string };
type DefinitionRow = typeof attributeDefinitions.$inferSelect;

@Injectable()
export class ListingService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly categories: CategoriesService,
    private readonly cards: ProductCardService,
  ) {}

  async list(query: ListProductsQuery): Promise<ProductListing> {
    const { page, pageSize } = query;
    const sort: ListingSortKey = query.sort ?? (query.q ? 'relevance' : 'newest');
    const scope = await this.categories.scope(query.category);

    const [filterDefinitions, selectedBrands] = await Promise.all([
      this.db
        .select({
          id: attributeDefinitions.id,
          key: attributeDefinitions.key,
          label: attributeDefinitions.label,
          type: attributeDefinitions.type,
          unit: attributeDefinitions.unit,
          scope: attributeDefinitions.scope,
        })
        .from(attributeDefinitions)
        .where(
          and(
            inArray(attributeDefinitions.categoryId, scope.categoryIds),
            eq(attributeDefinitions.isFilterable, true),
          ),
        ),
      this.resolveBrands(query.brand),
    ]);

    const filters: ListingFilters = {
      categoryIds: scope.categoryIds,
      // An unknown brand slug matches nothing, so the list is empty rather than unfiltered.
      brandIds: query.brand?.length ? selectedBrands.map((brand) => brand.id) : undefined,
      q: query.q,
      minPriceCents: query.minPrice,
      maxPriceCents: query.maxPrice,
      inStock: query.inStock,
      minRating: query.minRating,
      onSale: query.onSale,
      attrs: resolveAttrFilters(parseAttrParams(query), filterDefinitions),
    };

    const [[{ total }], idRows, facets] = await Promise.all([
      rawQuery<{ total: number }>(this.db, buildCountQuery(filters)),
      rawQuery<{ id: string }>(this.db, buildIdsQuery(filters, sort, page, pageSize)),
      this.facets(filters, selectedBrands, scope.leafCategoryId),
    ]);

    return {
      items: await this.cards.byIds(idRows.map((row) => row.id)),
      page,
      pageSize,
      total,
      category: scope.category,
      facets,
      appliedFilters: buildAppliedFilters({ filters, brands: selectedBrands }),
    };
  }

  /** The best matches for a search text, for suggestions. */
  async matchingIds(categoryIds: string[], q: string, limit: number): Promise<string[]> {
    const filters: ListingFilters = { categoryIds, q, attrs: [] };
    const rows = await rawQuery<{ id: string }>(
      this.db,
      buildIdsQuery(filters, 'relevance', 1, limit),
    );
    return rows.map((row) => row.id);
  }

  private async resolveBrands(slugs: string[] | undefined): Promise<BrandRow[]> {
    if (!slugs || slugs.length === 0) return [];
    return this.db
      .select({ id: brands.id, slug: brands.slug, name: brands.name })
      .from(brands)
      .where(inArray(brands.slug, slugs));
  }

  private async facets(
    filters: ListingFilters,
    selectedBrands: BrandRow[],
    leafCategoryId: string | null,
  ): Promise<ListingFacets> {
    const definitions = leafCategoryId ? await this.facetDefinitions(leafCategoryId) : [];
    const [brandRows, [price], [stock], [ratings], attributes] = await Promise.all([
      rawQuery<BrandRow & { count: number }>(this.db, buildBrandFacetQuery(filters)),
      rawQuery<{ min: number | null; max: number | null }>(this.db, buildPriceFacetQuery(filters)),
      rawQuery<{ count: number }>(this.db, buildStockFacetQuery(filters)),
      rawQuery<Record<string, number>>(this.db, buildRatingFacetQuery(filters)),
      Promise.all(definitions.map((definition) => this.attributeFacet(filters, definition))),
    ]);

    const brandValues = new Map<string, FacetValue>(
      brandRows.map((row) => [row.slug, { value: row.slug, label: row.name, count: row.count }]),
    );
    for (const brand of selectedBrands) {
      if (!brandValues.has(brand.slug)) {
        brandValues.set(brand.slug, { value: brand.slug, label: brand.name, count: 0 });
      }
    }

    return {
      brands: [...brandValues.values()].sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label, 'fr'),
      ),
      price: { min: price?.min ?? 0, max: price?.max ?? 0 },
      inStockCount: stock?.count ?? 0,
      ratings: RATING_STEPS.map((min) => ({ min, count: ratings?.[`r${min}`] ?? 0 })),
      attributes: attributes.filter((facet): facet is AttributeFacet => facet !== null),
    };
  }

  private facetDefinitions(categoryId: string): Promise<DefinitionRow[]> {
    return this.db
      .select()
      .from(attributeDefinitions)
      .where(
        and(
          eq(attributeDefinitions.categoryId, categoryId),
          eq(attributeDefinitions.isFilterable, true),
        ),
      )
      .orderBy(asc(attributeDefinitions.position));
  }

  private async attributeFacet(
    filters: ListingFilters,
    definition: DefinitionRow,
  ): Promise<AttributeFacet | null> {
    const base = {
      key: definition.key,
      label: definition.label,
      type: definition.type,
      unit: definition.unit,
      scope: definition.scope,
    };
    const numeric = definition.type === 'NUMBER';
    const rows = await rawQuery<AttributeValueCount & { min: number | null; max: number | null }>(
      this.db,
      buildAttributeFacetQuery(filters, {
        key: definition.key,
        definitionId: definition.id,
        scope: definition.scope,
        numeric,
      }),
    );
    if (numeric) return buildRangeFacet(base, rows[0]);

    const selected =
      filters.attrs.find((attr: AttrFilter) => attr.key === definition.key)?.values ?? [];
    const values = buildValueFacets(definition.type, rows, selected, definition.enumValues);
    return values.length > 0 ? { ...base, values } : null;
  }
}
