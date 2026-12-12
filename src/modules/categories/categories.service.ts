import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { count, eq } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { categories, products } from '../../database/schema';
import type { CategoryDetail, CategoryTreeNode } from '../catalog/catalog.types';
import { toImageRef } from '../catalog/image-ref';
import { CategoryIndex, type CategoryRow } from './category-index';

export interface CategoryScope {
  /** The category and its visible descendants, or every visible category. */
  categoryIds: string[];
  category: CategoryDetail | null;
  /** Set when the listing is for one category without visible children: spec facets apply. */
  leafCategoryId: string | null;
}

type ProductCounts = Map<string, number>;

function productsUnder(index: CategoryIndex, counts: ProductCounts, id: string): number {
  return index.subtreeIds(id).reduce((sum, categoryId) => sum + (counts.get(categoryId) ?? 0), 0);
}

function toDetail(index: CategoryIndex, counts: ProductCounts, row: CategoryRow): CategoryDetail {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    image: toImageRef(row.imagePublicId, row.name),
    breadcrumb: index.breadcrumb(row.id),
    children: index.visibleChildren(row.id).map((child) => ({
      id: child.id,
      name: child.name,
      slug: child.slug,
      productCount: productsUnder(index, counts, child.id),
    })),
  };
}

@Injectable()
export class CategoriesService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async loadIndex(): Promise<CategoryIndex> {
    return new CategoryIndex(await this.db.select().from(categories));
  }

  async tree(): Promise<CategoryTreeNode[]> {
    const { index, counts } = await this.load();
    const build = (row: CategoryRow): CategoryTreeNode => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      image: toImageRef(row.imagePublicId, row.name),
      productCount: productsUnder(index, counts, row.id),
      children: index.visibleChildren(row.id).map(build),
    });
    return index.visibleRoots().map(build);
  }

  async detail(slug: string): Promise<CategoryDetail> {
    const { index, counts } = await this.load();
    const row = index.findVisible(slug);
    if (!row) throw AppError.notFound('Category not found');
    return toDetail(index, counts, row);
  }

  /** Which categories a listing covers. An unknown or hidden slug is a 404. */
  async scope(slug?: string): Promise<CategoryScope> {
    const { index, counts } = await this.load();
    if (slug === undefined) {
      return { categoryIds: index.allVisibleIds(), category: null, leafCategoryId: null };
    }
    const row = index.findVisible(slug);
    if (!row) throw AppError.notFound('Category not found');
    return {
      categoryIds: index.subtreeIds(row.id),
      category: toDetail(index, counts, row),
      leafCategoryId: index.visibleChildren(row.id).length === 0 ? row.id : null,
    };
  }

  private async load(): Promise<{ index: CategoryIndex; counts: ProductCounts }> {
    const [index, rows] = await Promise.all([
      this.loadIndex(),
      this.db
        .select({ categoryId: products.categoryId, total: count() })
        .from(products)
        .where(eq(products.status, 'ACTIVE'))
        .groupBy(products.categoryId),
    ]);
    return { index, counts: new Map(rows.map((row) => [row.categoryId, row.total])) };
  }
}
