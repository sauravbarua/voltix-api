import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, count, eq } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { categories, products } from '../../database/schema';
import { AssetStorage } from '../../infrastructure/assets/asset-storage';
import { AssetsQueue } from '../../infrastructure/assets/assets.queue';
import { toImageRef } from '../catalog/image-ref';
import type { AdminCategory } from './admin-catalog.types';
import { checkParent } from './category-tree';
import type { CreateCategoryBody, UpdateCategoryBody } from './category.body';
import { conflict, orConflict } from './or-conflict';
import { firstFreeSlug } from './slug';

const toCategory = (row: typeof categories.$inferSelect): AdminCategory => ({
  id: row.id,
  parentId: row.parentId,
  name: row.name,
  slug: row.slug,
  description: row.description,
  image: toImageRef(row.imagePublicId, row.name),
  position: row.position,
  isActive: row.isActive,
});

const notFound = () => AppError.notFound('Category not found');
const DUPLICATE = 'A category with this slug already exists';

/** The tree is a few dozen rows: the rules (depth, cycles) run in memory on all of it. */
@Injectable()
export class CategoriesAdminService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly storage: AssetStorage,
    private readonly assets: AssetsQueue,
  ) {}

  async list(): Promise<AdminCategory[]> {
    const rows = await this.db
      .select()
      .from(categories)
      .orderBy(asc(categories.position), asc(categories.name));
    return rows.map(toCategory);
  }

  async create(input: CreateCategoryBody): Promise<AdminCategory> {
    const parentId = input.parentId ?? null;
    await this.checkPlacement(undefined, parentId);
    const slug =
      input.slug ?? (await firstFreeSlug(input.name, (candidate) => this.slugTaken(candidate)));
    const [created] = await orConflict(DUPLICATE, () =>
      this.db
        .insert(categories)
        .values({
          name: input.name,
          slug,
          parentId,
          description: input.description ?? null,
          position: input.position ?? 0,
          isActive: input.isActive ?? true,
        })
        .returning(),
    );
    return toCategory(created);
  }

  async update(id: string, input: UpdateCategoryBody): Promise<AdminCategory> {
    await this.require(id);
    if (input.parentId !== undefined) await this.checkPlacement(id, input.parentId);
    const [updated] = await orConflict(DUPLICATE, () =>
      this.db
        .update(categories)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
          ...(input.position !== undefined ? { position: input.position } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        })
        .where(eq(categories.id, id))
        .returning(),
    );
    return toCategory(updated);
  }

  async remove(id: string): Promise<void> {
    const category = await this.require(id);
    const [{ children }] = await this.db
      .select({ children: count() })
      .from(categories)
      .where(eq(categories.parentId, id));
    const [{ used }] = await this.db
      .select({ used: count() })
      .from(products)
      .where(eq(products.categoryId, id));
    if (children > 0 || used > 0)
      throw conflict('This category still has subcategories or products');
    await orConflict('This category still has subcategories or products', () =>
      this.db.delete(categories).where(eq(categories.id, id)),
    );
    if (category.imagePublicId) await this.assets.enqueueRemoval(category.imagePublicId);
  }

  async setImage(id: string, image: Buffer): Promise<AdminCategory> {
    await this.require(id);
    const publicId = `voltix/categories/${id}`;
    await this.storage.upload(image, publicId);
    const [updated] = await this.db
      .update(categories)
      .set({ imagePublicId: publicId })
      .where(eq(categories.id, id))
      .returning();
    return toCategory(updated);
  }

  async removeImage(id: string): Promise<AdminCategory> {
    const category = await this.require(id);
    if (!category.imagePublicId) return toCategory(category);
    const [updated] = await this.db
      .update(categories)
      .set({ imagePublicId: null })
      .where(eq(categories.id, id))
      .returning();
    await this.assets.enqueueRemoval(category.imagePublicId);
    return toCategory(updated);
  }

  /** The parent exists, the tree stays 3 levels deep without a cycle, and products stay in leaves. */
  private async checkPlacement(
    categoryId: string | undefined,
    parentId: string | null,
  ): Promise<void> {
    if (parentId === null) return;
    const nodes = await this.db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories);
    checkParent(nodes, categoryId, parentId);
    const [{ used }] = await this.db
      .select({ used: count() })
      .from(products)
      .where(eq(products.categoryId, parentId));
    if (used > 0)
      throw conflict('Products belong to leaf categories: this parent already has products');
  }

  private async require(id: string): Promise<typeof categories.$inferSelect> {
    const [category] = await this.db.select().from(categories).where(eq(categories.id, id));
    if (!category) throw notFound();
    return category;
  }

  private async slugTaken(slug: string): Promise<boolean> {
    const [found] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, slug));
    return found !== undefined;
  }
}
