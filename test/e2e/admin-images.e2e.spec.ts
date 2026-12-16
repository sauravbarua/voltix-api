import { eq } from 'drizzle-orm';
import request from 'supertest';
import { productImages } from '../../src/database/schema';
import type {
  AdminBrand,
  AdminCategory,
  AdminImage,
  AdminProduct,
} from '../../src/modules/admin-catalog/admin-catalog.types';
import { createUser } from '../factories';
import { unique } from '../factories/unique';
import {
  type AdminCatalogTestApp,
  queuedRemovals,
  startAdminCatalogApp,
} from '../helpers/admin-catalog-app';
import { authHeaders } from '../helpers/auth';
import {
  avifBytes,
  gifBytes,
  jpegBytes,
  oversizedPng,
  pngBytes,
  svgBytes,
  webpBytes,
} from '../helpers/image-fixtures';

describe('POST /admin/products/:id/images', () => {
  let testApp: AdminCatalogTestApp;
  let admin: { Authorization: string };
  let brandId: string;
  let categoryId: string;
  const http = () => request(testApp.app.getHttpServer());
  const upload = (
    productId: string,
    data: unknown,
    file: { bytes: Buffer; name: string; type: string } | undefined,
  ) => {
    const call = http().post(`/api/v1/admin/products/${productId}/images`).set(admin);
    if (data !== undefined)
      call.field('data', typeof data === 'string' ? data : JSON.stringify(data));
    if (file) call.attach('image', file.bytes, { filename: file.name, contentType: file.type });
    return call;
  };
  const avif = { bytes: avifBytes(), name: 'image.avif', type: 'image/avif' };
  const newProduct = async () =>
    (
      await http()
        .post('/api/v1/admin/products')
        .set(admin)
        .send({
          brandId,
          categoryId,
          name: unique('Produit'),
          shortDescription: 'Court',
          description: 'Long',
          variants: [{ sku: unique('SKU').toUpperCase(), priceCents: 1000 }],
        })
        .expect(201)
    ).body as AdminProduct;

  beforeAll(async () => {
    testApp = await startAdminCatalogApp();
    admin = await authHeaders(await createUser(testApp.db, { role: 'ADMIN' }));
    brandId = (
      (
        await http()
          .post('/api/v1/admin/brands')
          .set(admin)
          .send({ name: unique('Marque') })
          .expect(201)
      ).body as AdminBrand
    ).id;
    categoryId = (
      (
        await http()
          .post('/api/v1/admin/categories')
          .set(admin)
          .send({ name: unique('Rayon') })
          .expect(201)
      ).body as AdminCategory
    ).id;
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('stores the image under voltix/products/<productId>/<imageId> and answers the public id', async () => {
    const product = await newProduct();

    const response = await upload(product.id, { alt: 'Vue de face' }, avif).expect(201);

    const image = response.body as AdminImage;
    expect(image).toMatchObject({ alt: 'Vue de face', position: 0, variantId: null });
    expect(image.publicId).toBe(`voltix/products/${product.id}/${image.id}`);
    expect(testApp.storage.stored.get(image.publicId)).toEqual(avifBytes());
    const [row] = await testApp.db
      .select()
      .from(productImages)
      .where(eq(productImages.id, image.id));
    expect(row.publicId).toBe(image.publicId);
  });

  it.each([
    ['JPEG', jpegBytes(), 'image/jpeg'],
    ['PNG', pngBytes(), 'image/png'],
    ['WebP', webpBytes(), 'image/webp'],
    ['AVIF', avifBytes(), 'image/avif'],
  ])('accepts a %s image', async (_name, bytes, type) => {
    const product = await newProduct();

    await upload(product.id, { alt: 'x' }, { bytes, name: 'file', type }).expect(201);
  });

  it('numbers the images after the last one, unless a position is given, and shows them on the product', async () => {
    const product = await newProduct();

    const first = (await upload(product.id, { alt: 'Un' }, avif).expect(201)).body as AdminImage;
    const second = (await upload(product.id, { alt: 'Deux' }, avif).expect(201)).body as AdminImage;
    const placed = (await upload(product.id, { alt: 'Trois', position: 0 }, avif).expect(201))
      .body as AdminImage;

    expect([first.position, second.position, placed.position]).toEqual([0, 1, 0]);
    const full = (await http().get(`/api/v1/admin/products/${product.id}`).set(admin).expect(200))
      .body as AdminProduct;
    expect(full.images.map((image) => image.alt)).toEqual(['Un', 'Trois', 'Deux']);
  });

  it('attaches an image to a variant of the product, and refuses the variant of another product', async () => {
    const product = await newProduct();
    const other = await newProduct();

    const image = (
      await upload(product.id, { alt: 'Variante', variantId: product.variants[0].id }, avif).expect(
        201,
      )
    ).body as AdminImage;

    expect(image.variantId).toBe(product.variants[0].id);
    await upload(product.id, { alt: 'Autre', variantId: other.variants[0].id }, avif).expect(400);
  });

  it.each([
    ['a GIF sent as a PNG', gifBytes(), 'image/png'],
    ['an SVG sent as a JPEG', svgBytes(), 'image/jpeg'],
    ['an empty file', Buffer.alloc(0), 'image/png'],
  ])('refuses %s by its first bytes, and stores nothing', async (_name, bytes, type) => {
    const product = await newProduct();
    const before = testApp.storage.uploads.length;

    await upload(product.id, { alt: 'x' }, { bytes, name: 'file.png', type }).expect(400);

    expect(testApp.storage.uploads).toHaveLength(before);
    expect(
      await testApp.db.select().from(productImages).where(eq(productImages.productId, product.id)),
    ).toEqual([]);
  });

  it('refuses an image over 2 MB', async () => {
    const product = await newProduct();
    const before = testApp.storage.uploads.length;

    await upload(
      product.id,
      { alt: 'x' },
      { bytes: oversizedPng(), name: 'big.png', type: 'image/png' },
    ).expect(413);

    expect(testApp.storage.uploads).toHaveLength(before);
  });

  it.each([
    ['no data field', undefined],
    ['data that is not JSON', 'not json'],
    ['data without an alt text', {}],
    ['data with a blank alt text', { alt: '  ' }],
    ['data with a bad variant id', { alt: 'x', variantId: 'nope' }],
    ['data with a negative position', { alt: 'x', position: -1 }],
  ])('refuses %s', async (_name, data) => {
    const product = await newProduct();

    const response = await upload(product.id, data, avif).expect(400);

    expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('refuses a request without an image', async () => {
    const product = await newProduct();

    await upload(product.id, { alt: 'x' }, undefined).expect(400);
  });

  it('answers 404 for an unknown product, 401 without a login and 403 for a customer', async () => {
    const id = 'b0b0b0b0-0000-4000-8000-000000000000';
    await upload(id, { alt: 'x' }, avif).expect(404);
    const customer = await authHeaders(await createUser(testApp.db));
    await http()
      .post(`/api/v1/admin/products/${id}/images`)
      .attach('image', avifBytes(), 'image.avif')
      .expect(401);
    await http()
      .post(`/api/v1/admin/products/${id}/images`)
      .set(customer)
      .attach('image', avifBytes(), 'image.avif')
      .expect(403);
  });

  it('answers 502 when the storage fails, and keeps no row', async () => {
    const product = await newProduct();
    testApp.storage.failNextUpload = true;

    await upload(product.id, { alt: 'x' }, avif).expect(502);

    expect(
      await testApp.db.select().from(productImages).where(eq(productImages.productId, product.id)),
    ).toEqual([]);
  });

  describe('DELETE /admin/images/:id', () => {
    it('removes the row at once and queues the removal of the stored image', async () => {
      const product = await newProduct();
      const image = (await upload(product.id, { alt: 'x' }, avif).expect(201)).body as AdminImage;

      await http().delete(`/api/v1/admin/images/${image.id}`).set(admin).expect(204);

      expect(
        await testApp.db.select().from(productImages).where(eq(productImages.id, image.id)),
      ).toEqual([]);
      expect(await queuedRemovals(testApp.app)).toContain(image.publicId);
      await http().delete(`/api/v1/admin/images/${image.id}`).set(admin).expect(404);
    });
  });
});
