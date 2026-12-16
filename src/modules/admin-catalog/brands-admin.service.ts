import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, count, eq } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { brands, products } from '../../database/schema';
import { AssetStorage } from '../../infrastructure/assets/asset-storage';
import { AssetsQueue } from '../../infrastructure/assets/assets.queue';
import { toImageRef } from '../catalog/image-ref';
import type { AdminBrand } from './admin-catalog.types';
import type { CreateBrandBody, UpdateBrandBody } from './brand.body';
import { conflict, orConflict } from './or-conflict';
import { firstFreeSlug } from './slug';

const toBrand = (row: typeof brands.$inferSelect): AdminBrand => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  description: row.description,
  logo: toImageRef(row.logoPublicId, row.name),
});

const notFound = () => AppError.notFound('Brand not found');

@Injectable()
export class BrandsAdminService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly storage: AssetStorage,
    private readonly assets: AssetsQueue,
  ) {}

  async list(): Promise<AdminBrand[]> {
    return (await this.db.select().from(brands).orderBy(asc(brands.name))).map(toBrand);
  }

  async create(input: CreateBrandBody): Promise<AdminBrand> {
    const slug =
      input.slug ?? (await firstFreeSlug(input.name, (candidate) => this.slugTaken(candidate)));
    const [created] = await orConflict('A brand with this name or slug already exists', () =>
      this.db
        .insert(brands)
        .values({ name: input.name, slug, description: input.description ?? null })
        .returning(),
    );
    return toBrand(created);
  }

  async update(id: string, input: UpdateBrandBody): Promise<AdminBrand> {
    const [updated] = await orConflict('A brand with this name or slug already exists', () =>
      this.db
        .update(brands)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        })
        .where(eq(brands.id, id))
        .returning(),
    );
    if (!updated) throw notFound();
    return toBrand(updated);
  }

  async remove(id: string): Promise<void> {
    const [brand] = await this.db.select().from(brands).where(eq(brands.id, id));
    if (!brand) throw notFound();
    const [{ used }] = await this.db
      .select({ used: count() })
      .from(products)
      .where(eq(products.brandId, id));
    if (used > 0) throw conflict('This brand still has products');
    // The foreign key refuses the delete if a product was added in between.
    await orConflict('This brand still has products', () =>
      this.db.delete(brands).where(eq(brands.id, id)),
    );
    if (brand.logoPublicId) await this.assets.enqueueRemoval(brand.logoPublicId);
  }

  async setLogo(id: string, image: Buffer): Promise<AdminBrand> {
    const [brand] = await this.db.select().from(brands).where(eq(brands.id, id));
    if (!brand) throw notFound();
    // One stable id per brand: a new logo replaces the old one in place.
    const publicId = `voltix/brands/${id}`;
    await this.storage.upload(image, publicId);
    const [updated] = await this.db
      .update(brands)
      .set({ logoPublicId: publicId })
      .where(eq(brands.id, id))
      .returning();
    return toBrand(updated);
  }

  async removeLogo(id: string): Promise<AdminBrand> {
    const [brand] = await this.db.select().from(brands).where(eq(brands.id, id));
    if (!brand) throw notFound();
    if (!brand.logoPublicId) return toBrand(brand);
    const [updated] = await this.db
      .update(brands)
      .set({ logoPublicId: null })
      .where(eq(brands.id, id))
      .returning();
    await this.assets.enqueueRemoval(brand.logoPublicId);
    return toBrand(updated);
  }

  private async slugTaken(slug: string): Promise<boolean> {
    const [found] = await this.db
      .select({ id: brands.id })
      .from(brands)
      .where(eq(brands.slug, slug));
    return found !== undefined;
  }
}
