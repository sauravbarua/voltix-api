import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Database } from '../../database/database.type';
import { productVariants, products } from '../../database/schema';
import { BrandsService } from '../brands/brands.service';
import { CategoriesService } from '../categories/categories.service';
import { ProductCardService } from '../products/product-card.service';
import type { HomeResponse, SitemapResponse } from './catalog.types';

const HOME_SECTION_SIZE = 8;

@Injectable()
export class CatalogService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly categories: CategoriesService,
    private readonly brands: BrandsService,
    private readonly cards: ProductCardService,
  ) {}

  async home(): Promise<HomeResponse> {
    const index = await this.categories.loadIndex();
    const categoryIds = index.allVisibleIds();
    const [tree, dealIds, newIds, topBrands] = await Promise.all([
      this.categories.tree(),
      this.dealIds(categoryIds),
      this.newIds(categoryIds),
      this.brands.top(HOME_SECTION_SIZE),
    ]);
    const [deals, newArrivals] = await Promise.all([
      this.cards.byIds(dealIds),
      this.cards.byIds(newIds),
    ]);
    return {
      categories: tree.map((node) => ({
        id: node.id,
        name: node.name,
        slug: node.slug,
        image: node.image,
        productCount: node.productCount,
      })),
      deals,
      newArrivals,
      topBrands,
    };
  }

  async sitemap(): Promise<SitemapResponse> {
    const index = await this.categories.loadIndex();
    const categoryIds = index.allVisibleIds();
    const [productRows, brandRows] = await Promise.all([
      categoryIds.length === 0
        ? []
        : this.db
            .select({ slug: products.slug, updatedAt: products.updatedAt })
            .from(products)
            .where(and(eq(products.status, 'ACTIVE'), inArray(products.categoryId, categoryIds)))
            .orderBy(asc(products.slug)),
      this.brands.sitemapEntries(),
    ]);
    const entry = (row: { slug: string; updatedAt: Date }) => ({
      slug: row.slug,
      updatedAt: row.updatedAt.toISOString(),
    });
    return {
      products: productRows.map(entry),
      categories: index.visibleRows().map(entry),
      brands: brandRows.map(entry),
    };
  }

  /** Products with the biggest relative discount on any active variant. */
  private async dealIds(categoryIds: string[]): Promise<string[]> {
    if (categoryIds.length === 0) return [];
    const discount = sql<number>`max((${productVariants.compareAtPriceCents} - ${productVariants.priceCents})::float8 / ${productVariants.compareAtPriceCents})`;
    const rows = await this.db
      .select({ id: productVariants.productId })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(
        and(
          eq(products.status, 'ACTIVE'),
          inArray(products.categoryId, categoryIds),
          eq(productVariants.isActive, true),
          isNotNull(productVariants.compareAtPriceCents),
        ),
      )
      .groupBy(productVariants.productId)
      .orderBy(desc(discount), asc(productVariants.productId))
      .limit(HOME_SECTION_SIZE);
    return rows.map((row) => row.id);
  }

  private async newIds(categoryIds: string[]): Promise<string[]> {
    if (categoryIds.length === 0) return [];
    const rows = await this.db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.status, 'ACTIVE'), inArray(products.categoryId, categoryIds)))
      .orderBy(desc(products.publishedAt), asc(products.id))
      .limit(HOME_SECTION_SIZE);
    return rows.map((row) => row.id);
  }
}
