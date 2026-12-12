import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, eq, inArray } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { brands, products } from '../../database/schema';
import type { BrandSummary } from '../catalog/catalog.types';
import { toImageRef } from '../catalog/image-ref';
import { CategoriesService } from '../categories/categories.service';

function toSummary(brand: typeof brands.$inferSelect, productCount: number): BrandSummary {
  return {
    id: brand.id,
    name: brand.name,
    slug: brand.slug,
    description: brand.description,
    logo: toImageRef(brand.logoPublicId, brand.name),
    productCount,
  };
}

@Injectable()
export class BrandsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly categories: CategoriesService,
  ) {}

  /** Brands with at least one visible product, by name. */
  async list(): Promise<BrandSummary[]> {
    const categoryIds = await this.visibleCategoryIds();
    if (categoryIds.length === 0) return [];
    const rows = await this.db
      .select({ brand: brands, productCount: count(products.id) })
      .from(brands)
      .innerJoin(
        products,
        and(
          eq(products.brandId, brands.id),
          eq(products.status, 'ACTIVE'),
          inArray(products.categoryId, categoryIds),
        ),
      )
      .groupBy(brands.id);
    return rows
      .map((row) => toSummary(row.brand, row.productCount))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  async top(limit: number): Promise<BrandSummary[]> {
    const all = await this.list();
    return all
      .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name, 'fr'))
      .slice(0, limit);
  }

  async detail(slug: string): Promise<BrandSummary> {
    const [brand] = await this.db.select().from(brands).where(eq(brands.slug, slug)).limit(1);
    if (!brand) throw AppError.notFound('Brand not found');
    const categoryIds = await this.visibleCategoryIds();
    if (categoryIds.length === 0) return toSummary(brand, 0);
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(products)
      .where(
        and(
          eq(products.brandId, brand.id),
          eq(products.status, 'ACTIVE'),
          inArray(products.categoryId, categoryIds),
        ),
      );
    return toSummary(brand, total);
  }

  async sitemapEntries(): Promise<{ slug: string; updatedAt: Date }[]> {
    const categoryIds = await this.visibleCategoryIds();
    if (categoryIds.length === 0) return [];
    return this.db
      .select({ slug: brands.slug, updatedAt: brands.updatedAt })
      .from(brands)
      .innerJoin(
        products,
        and(
          eq(products.brandId, brands.id),
          eq(products.status, 'ACTIVE'),
          inArray(products.categoryId, categoryIds),
        ),
      )
      .groupBy(brands.id);
  }

  private async visibleCategoryIds(): Promise<string[]> {
    return (await this.categories.loadIndex()).allVisibleIds();
  }
}
