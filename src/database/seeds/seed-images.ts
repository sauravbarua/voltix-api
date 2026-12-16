import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq, notExists } from 'drizzle-orm';
import { parseEnv } from '../../config/env.schema';
import { configureCloudinary, uploadImage } from '../../infrastructure/assets/cloudinary-upload';
import { productImages, products } from '../schema';
import { placeholderPng } from './placeholder-png';

const PARALLEL_UPLOADS = 4;

/**
 * Gives every product without an image one generated placeholder, stored in Cloudinary under the
 * same public id scheme as the admin upload. Run it again and only the products still without an
 * image are touched.
 */
async function seedImages(): Promise<void> {
  const env = parseEnv(process.env);
  configureCloudinary({
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
  });
  const db = drizzle(env.DATABASE_URL);
  try {
    const missing = await db
      .select({ id: products.id, slug: products.slug, name: products.name })
      .from(products)
      .where(
        notExists(
          db
            .select({ id: productImages.id })
            .from(productImages)
            .where(eq(productImages.productId, products.id)),
        ),
      );

    for (let start = 0; start < missing.length; start += PARALLEL_UPLOADS) {
      await Promise.all(
        missing.slice(start, start + PARALLEL_UPLOADS).map(async (product) => {
          const id = randomUUID();
          const publicId = `voltix/products/${product.id}/${id}`;
          await uploadImage(placeholderPng(product.slug), publicId);
          await db
            .insert(productImages)
            .values({ id, productId: product.id, publicId, alt: product.name, position: 0 });
        }),
      );
    }
    console.log(`Images done. Products given an image: ${missing.length}`);
  } finally {
    await db.$client.end();
  }
}

seedImages().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
