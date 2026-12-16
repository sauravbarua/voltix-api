import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { productImages, productVariants, products } from '../../database/schema';
import { AssetStorage } from '../../infrastructure/assets/asset-storage';
import { AssetsQueue } from '../../infrastructure/assets/assets.queue';
import type { AdminImage } from './admin-catalog.types';
import { invalid } from './or-conflict';

const toImage = (row: typeof productImages.$inferSelect): AdminImage => ({
  id: row.id,
  publicId: row.publicId,
  alt: row.alt,
  position: row.position,
  variantId: row.variantId,
});

@Injectable()
export class ProductImagesAdminService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly storage: AssetStorage,
    private readonly assets: AssetsQueue,
  ) {}

  async add(
    productId: string,
    image: Buffer,
    data: { alt: string; position?: number | undefined; variantId?: string | undefined },
  ): Promise<AdminImage> {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId));
    if (!product) throw AppError.notFound('Product not found');
    if (data.variantId) {
      const [variant] = await this.db
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(
          and(eq(productVariants.id, data.variantId), eq(productVariants.productId, productId)),
        );
      if (!variant) throw invalid('The variant does not belong to this product');
    }

    // The row id is chosen first so the public id is stable: voltix/products/<productId>/<imageId>.
    const id = randomUUID();
    const publicId = `voltix/products/${productId}/${id}`;
    await this.storage.upload(image, publicId);
    try {
      const [created] = await this.db
        .insert(productImages)
        .values({
          id,
          productId,
          variantId: data.variantId ?? null,
          publicId,
          alt: data.alt,
          position:
            data.position ??
            sql<number>`(select coalesce(max(position) + 1, 0) from product_images where product_id = ${productId}::uuid)`,
        })
        .returning();
      return toImage(created);
    } catch (error) {
      // The image is stored but nothing points to it: clean it up.
      await this.assets.enqueueRemoval(publicId);
      throw error;
    }
  }

  async remove(imageId: string): Promise<void> {
    const [image] = await this.db
      .delete(productImages)
      .where(eq(productImages.id, imageId))
      .returning();
    if (!image) throw AppError.notFound('Image not found');
    await this.assets.enqueueRemoval(image.publicId);
  }
}
