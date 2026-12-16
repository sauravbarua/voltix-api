import { eq } from 'drizzle-orm';
import request from 'supertest';
import { brands, categories } from '../../src/database/schema';
import type {
  AdminAttribute,
  AdminBrand,
  AdminCategory,
} from '../../src/modules/admin-catalog/admin-catalog.types';
import { createUser } from '../factories';
import { unique } from '../factories/unique';
import {
  type AdminCatalogTestApp,
  queuedRemovals,
  startAdminCatalogApp,
} from '../helpers/admin-catalog-app';
import { authHeaders } from '../helpers/auth';
import { avifBytes, gifBytes, oversizedPng, pngBytes } from '../helpers/image-fixtures';

describe('admin brands, categories and attributes', () => {
  let testApp: AdminCatalogTestApp;
  let admin: { Authorization: string };
  const http = () => request(testApp.app.getHttpServer());
  const api = {
    get: (path: string) => http().get(`/api/v1/admin${path}`).set(admin),
    post: (path: string) => http().post(`/api/v1/admin${path}`).set(admin),
    patch: (path: string) => http().patch(`/api/v1/admin${path}`).set(admin),
    put: (path: string) => http().put(`/api/v1/admin${path}`).set(admin),
    delete: (path: string) => http().delete(`/api/v1/admin${path}`).set(admin),
  };
  const newBrand = async (name = unique('Marque')) =>
    (await api.post('/brands').send({ name }).expect(201)).body as AdminBrand;
  const newCategory = async (parentId?: string, name = unique('Rayon')) =>
    (await api.post('/categories').send({ name, parentId }).expect(201)).body as AdminCategory;

  beforeAll(async () => {
    testApp = await startAdminCatalogApp();
    admin = await authHeaders(await createUser(testApp.db, { role: 'ADMIN' }));
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('needs an admin on every route', async () => {
    const customer = await authHeaders(await createUser(testApp.db));
    const id = '0b0f6e2a-4a5c-4c43-8d1e-2f6d1d5a9b11';
    for (const [method, path] of [
      ['get', '/brands'],
      ['post', '/brands'],
      ['put', `/brands/${id}/logo`],
      ['get', '/categories'],
      ['delete', `/categories/${id}`],
      ['get', `/categories/${id}/attributes`],
      ['patch', `/attributes/${id}`],
    ] as const) {
      await http()[method](`/api/v1/admin${path}`).expect(401);
      await http()[method](`/api/v1/admin${path}`).set(customer).expect(403);
    }
  });

  describe('brands', () => {
    it('creates a brand with a slug made from its name, and lists it', async () => {
      const name = unique('Écouteurs Pro');

      const brand = (await api.post('/brands').send({ name, description: ' Du son ' }).expect(201))
        .body as AdminBrand;

      expect(brand).toMatchObject({ name, description: 'Du son', logo: null });
      expect(brand.slug).toMatch(/^ecouteurs-pro-[a-f0-9]{8}$/);
      const list = (await api.get('/brands').expect(200)).body as AdminBrand[];
      expect(list.map((item) => item.id)).toContain(brand.id);
    });

    it('answers 409 for a duplicate name or slug, and 400 for a bad body', async () => {
      const brand = await newBrand();

      await api.post('/brands').send({ name: brand.name }).expect(409);
      await api
        .post('/brands')
        .send({ name: unique('Autre'), slug: brand.slug })
        .expect(409);
      await api.post('/brands').send({ name: '  ' }).expect(400);
      await api
        .post('/brands')
        .send({ name: unique('X'), slug: 'Pas Un Slug' })
        .expect(400);
    });

    it('updates a brand, including its slug, and refuses an empty patch and an unknown brand', async () => {
      const brand = await newBrand();
      const slug = unique('nouveau-slug');

      const updated = (
        await api.patch(`/brands/${brand.id}`).send({ slug, description: null }).expect(200)
      ).body as AdminBrand;

      expect(updated).toMatchObject({ id: brand.id, slug, name: brand.name, description: null });
      await api.patch(`/brands/${brand.id}`).send({}).expect(400);
      await api
        .patch('/brands/b0b0b0b0-0000-4000-8000-000000000000')
        .send({ name: 'x' })
        .expect(404);
    });

    it('deletes a brand without products (one with products is refused in the products tests)', async () => {
      const free = await newBrand();
      await api.delete(`/brands/${free.id}`).expect(204);
      const [gone] = await testApp.db.select().from(brands).where(eq(brands.id, free.id));
      expect(gone).toBeUndefined();
      await api.delete(`/brands/${free.id}`).expect(404);
    });

    it('stores a logo under a stable public id, replaces it in place, and queues the removal of a deleted one', async () => {
      const brand = await newBrand();

      const first = (
        await api
          .put(`/brands/${brand.id}/logo`)
          .attach('image', avifBytes(), { filename: 'logo.avif', contentType: 'image/avif' })
          .expect(200)
      ).body as AdminBrand;
      expect(first.logo).toEqual({ publicId: `voltix/brands/${brand.id}`, alt: brand.name });
      expect(testApp.storage.stored.get(`voltix/brands/${brand.id}`)).toEqual(avifBytes());

      await api
        .put(`/brands/${brand.id}/logo`)
        .field('data', '{}')
        .attach('image', pngBytes(), { filename: 'logo.png', contentType: 'image/png' })
        .expect(200);
      expect(testApp.storage.stored.get(`voltix/brands/${brand.id}`)).toEqual(pngBytes());

      const removed = (await api.delete(`/brands/${brand.id}/logo`).expect(200)).body as AdminBrand;
      expect(removed.logo).toBeNull();
      expect(await queuedRemovals(testApp.app)).toContain(`voltix/brands/${brand.id}`);
    });

    it('queues the removal of the logo when the brand is deleted', async () => {
      const brand = await newBrand();
      await api
        .put(`/brands/${brand.id}/logo`)
        .attach('image', pngBytes(), { filename: 'l.png', contentType: 'image/png' })
        .expect(200);

      await api.delete(`/brands/${brand.id}`).expect(204);

      expect(await queuedRemovals(testApp.app)).toContain(`voltix/brands/${brand.id}`);
    });

    it('refuses what is not a JPEG, PNG, WebP or AVIF image, whatever the client says', async () => {
      const brand = await newBrand();
      const before = testApp.storage.uploads.length;

      await api
        .put(`/brands/${brand.id}/logo`)
        .attach('image', gifBytes(), { filename: 'logo.png', contentType: 'image/png' })
        .expect(400);
      await api
        .put(`/brands/${brand.id}/logo`)
        .attach('image', Buffer.from('<svg/>'), {
          filename: 'logo.svg',
          contentType: 'image/svg+xml',
        })
        .expect(400);
      await api.put(`/brands/${brand.id}/logo`).expect(400);
      await api
        .put(`/brands/${brand.id}/logo`)
        .field('data', 'not json')
        .attach('image', pngBytes(), { filename: 'l.png', contentType: 'image/png' })
        .expect(400);

      expect(testApp.storage.uploads).toHaveLength(before);
    });

    it('refuses an image over 2 MB while it uploads', async () => {
      const brand = await newBrand();
      const before = testApp.storage.uploads.length;

      await api
        .put(`/brands/${brand.id}/logo`)
        .attach('image', oversizedPng(), { filename: 'big.png', contentType: 'image/png' })
        .expect(413);

      expect(testApp.storage.uploads).toHaveLength(before);
    });

    it('answers 404 for the logo of an unknown brand, and 502 when the storage fails, keeping the old logo', async () => {
      await api
        .put('/brands/b0b0b0b0-0000-4000-8000-000000000000/logo')
        .attach('image', pngBytes(), { filename: 'l.png', contentType: 'image/png' })
        .expect(404);
      const brand = await newBrand();
      testApp.storage.failNextUpload = true;

      await api
        .put(`/brands/${brand.id}/logo`)
        .attach('image', pngBytes(), { filename: 'l.png', contentType: 'image/png' })
        .expect(502);

      const [row] = await testApp.db.select().from(brands).where(eq(brands.id, brand.id));
      expect(row.logoPublicId).toBeNull();
    });
  });

  describe('categories', () => {
    it('builds a tree three levels deep and refuses a fourth', async () => {
      const root = await newCategory();
      const child = await newCategory(root.id);
      const leaf = await newCategory(child.id);

      expect(leaf).toMatchObject({ parentId: child.id, isActive: true, position: 0 });
      await api
        .post('/categories')
        .send({ name: unique('Trop profond'), parentId: leaf.id })
        .expect(409);
      await api
        .post('/categories')
        .send({ name: unique('Orphelin'), parentId: 'b0b0b0b0-0000-4000-8000-000000000000' })
        .expect(400);
    });

    it('moves a category, and refuses a cycle or a move that makes the tree too deep', async () => {
      const a = await newCategory();
      const b = await newCategory(a.id);
      const c = await newCategory(b.id);
      const other = await newCategory();

      await api.patch(`/categories/${a.id}`).send({ parentId: c.id }).expect(409);
      await api.patch(`/categories/${a.id}`).send({ parentId: a.id }).expect(409);
      await api.patch(`/categories/${other.id}`).send({ parentId: c.id }).expect(409);
      const moved = (
        await api.patch(`/categories/${c.id}`).send({ parentId: null, position: 4 }).expect(200)
      ).body as AdminCategory;
      expect(moved).toMatchObject({ parentId: null, position: 4 });
    });

    it('updates the name, the slug and the visibility, and answers 409 for a duplicate slug', async () => {
      const first = await newCategory();
      const second = await newCategory();

      const updated = (
        await api
          .patch(`/categories/${first.id}`)
          .send({ name: 'Renommée', isActive: false, slug: unique('renommee') })
          .expect(200)
      ).body as AdminCategory;

      expect(updated).toMatchObject({ name: 'Renommée', isActive: false });
      await api.patch(`/categories/${second.id}`).send({ slug: updated.slug }).expect(409);
      await api.patch(`/categories/${second.id}`).send({}).expect(400);
    });

    it('deletes a leaf, and refuses a category that has subcategories', async () => {
      const root = await newCategory();
      const child = await newCategory(root.id);

      await api.delete(`/categories/${root.id}`).expect(409);
      await api.delete(`/categories/${child.id}`).expect(204);
      await api.delete(`/categories/${root.id}`).expect(204);
      const [gone] = await testApp.db.select().from(categories).where(eq(categories.id, root.id));
      expect(gone).toBeUndefined();
    });

    it('stores a category image under a stable public id and queues its removal', async () => {
      const category = await newCategory();

      const withImage = (
        await api
          .put(`/categories/${category.id}/image`)
          .attach('image', avifBytes(), { filename: 'c.avif', contentType: 'image/avif' })
          .expect(200)
      ).body as AdminCategory;

      expect(withImage.image).toEqual({
        publicId: `voltix/categories/${category.id}`,
        alt: category.name,
      });
      await api.delete(`/categories/${category.id}/image`).expect(200);
      expect(await queuedRemovals(testApp.app)).toContain(`voltix/categories/${category.id}`);
    });
  });

  describe('attributes', () => {
    const color = {
      key: 'color',
      label: 'Couleur',
      type: 'ENUM',
      scope: 'VARIANT',
      groupLabel: 'Options',
      enumValues: ['Noir', 'Blanc'],
    };

    it('defines specs and axes on a leaf category, and lists them', async () => {
      const category = await newCategory();

      const created = (
        await api.post(`/categories/${category.id}/attributes`).send(color).expect(201)
      ).body as AdminAttribute;
      await api
        .post(`/categories/${category.id}/attributes`)
        .send({
          key: 'screen_size',
          label: 'Écran',
          type: 'NUMBER',
          scope: 'PRODUCT',
          groupLabel: 'Affichage',
          unit: 'pouces',
          isFilterable: true,
        })
        .expect(201);

      expect(created).toMatchObject({
        key: 'color',
        type: 'ENUM',
        enumValues: ['Noir', 'Blanc'],
        isFilterable: false,
        unit: null,
      });
      const list = (await api.get(`/categories/${category.id}/attributes`).expect(200))
        .body as AdminAttribute[];
      expect(list.map((item) => item.key).sort()).toEqual(['color', 'screen_size']);
    });

    it('refuses a duplicate key, a bad definition, a parent category and an unknown category', async () => {
      const root = await newCategory();
      const leaf = await newCategory(root.id);
      await api.post(`/categories/${leaf.id}/attributes`).send(color).expect(201);

      await api.post(`/categories/${leaf.id}/attributes`).send(color).expect(409);
      await api
        .post(`/categories/${leaf.id}/attributes`)
        .send({ ...color, key: 'x', enumValues: undefined })
        .expect(400);
      await api
        .post(`/categories/${leaf.id}/attributes`)
        .send({ ...color, key: 'Bad Key' })
        .expect(400);
      await api.post(`/categories/${root.id}/attributes`).send(color).expect(409);
      await api
        .post('/categories/b0b0b0b0-0000-4000-8000-000000000000/attributes')
        .send(color)
        .expect(404);
    });

    it('updates the label and the list of values, never the key, and deletes an unused definition', async () => {
      const category = await newCategory();
      const created = (
        await api.post(`/categories/${category.id}/attributes`).send(color).expect(201)
      ).body as AdminAttribute;

      const updated = (
        await api
          .patch(`/attributes/${created.id}`)
          .send({ label: 'Teinte', enumValues: ['Noir', 'Blanc', 'Rouge'] })
          .expect(200)
      ).body as AdminAttribute;

      expect(updated).toMatchObject({
        key: 'color',
        label: 'Teinte',
        enumValues: ['Noir', 'Blanc', 'Rouge'],
      });
      await api.patch(`/attributes/${created.id}`).send({ key: 'other' }).expect(400);
      await api.delete(`/attributes/${created.id}`).expect(204);
      await api.delete(`/attributes/${created.id}`).expect(404);
    });
  });
});
