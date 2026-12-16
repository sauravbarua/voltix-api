import { eq } from 'drizzle-orm';
import request from 'supertest';
import { products, stockMovements } from '../../src/database/schema';
import type {
  AdminBrand,
  AdminCategory,
  AdminProduct,
  AdminProductSummary,
  InventoryRow,
  Page,
  StockMovement,
} from '../../src/modules/admin-catalog/admin-catalog.types';
import { createUser } from '../factories';
import { unique } from '../factories/unique';
import { type AdminCatalogTestApp, startAdminCatalogApp } from '../helpers/admin-catalog-app';
import { authHeaders } from '../helpers/auth';
import { stockMismatches } from '../helpers/inventory-db';

describe('admin products, variants and stock', () => {
  let testApp: AdminCatalogTestApp;
  let admin: { Authorization: string };
  let adminId: string;
  let brand: AdminBrand;
  let category: AdminCategory;
  const http = () => request(testApp.app.getHttpServer());
  const api = {
    get: (path: string) => http().get(`/api/v1/admin${path}`).set(admin),
    post: (path: string) => http().post(`/api/v1/admin${path}`).set(admin),
    patch: (path: string) => http().patch(`/api/v1/admin${path}`).set(admin),
    delete: (path: string) => http().delete(`/api/v1/admin${path}`).set(admin),
  };
  const sku = () => unique('SKU').toUpperCase();
  const variant = (attributes: Record<string, string | number> = {}, extra: object = {}) => ({
    sku: sku(),
    priceCents: 59_900,
    stock: 10,
    attributes,
    ...extra,
  });
  const productBody = (variants: object[], extra: object = {}) => ({
    brandId: brand.id,
    categoryId: category.id,
    name: unique('Casque'),
    shortDescription: 'Un casque',
    description: 'Un casque, en plus long.',
    variants,
    ...extra,
  });
  const create = async (variants: object[], extra: object = {}) =>
    (await api.post('/products').send(productBody(variants, extra)).expect(201))
      .body as AdminProduct;

  beforeAll(async () => {
    testApp = await startAdminCatalogApp();
    const user = await createUser(testApp.db, { role: 'ADMIN' });
    adminId = user.id;
    admin = await authHeaders(user);
    brand = (
      await api
        .post('/brands')
        .send({ name: unique('Marque') })
        .expect(201)
    ).body as AdminBrand;
    category = (
      await api
        .post('/categories')
        .send({ name: unique('Casques') })
        .expect(201)
    ).body as AdminCategory;
    for (const definition of [
      {
        key: 'screen_size',
        label: 'Écran',
        type: 'NUMBER',
        scope: 'PRODUCT',
        groupLabel: 'Affichage',
        unit: 'pouces',
      },
      {
        key: 'wireless',
        label: 'Sans fil',
        type: 'BOOLEAN',
        scope: 'PRODUCT',
        groupLabel: 'Connectivité',
      },
      {
        key: 'ram_gb',
        label: 'Mémoire',
        type: 'NUMBER',
        scope: 'VARIANT',
        groupLabel: 'Options',
        unit: 'Go',
      },
      {
        key: 'color',
        label: 'Couleur',
        type: 'ENUM',
        scope: 'VARIANT',
        groupLabel: 'Options',
        enumValues: ['Noir', 'Blanc'],
      },
    ]) {
      await api.post(`/categories/${category.id}/attributes`).send(definition).expect(201);
    }
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('POST /admin/products', () => {
    it('creates a DRAFT product with its specs, variants, axes, swatches and opening stock', async () => {
      const body = productBody(
        [
          variant(
            { ram_gb: 8, color: 'Noir' },
            { ean: '3760123456789', compareAtPriceCents: 69_900, swatches: { color: '#111111' } },
          ),
          variant(
            { ram_gb: 16, color: 'Blanc' },
            { priceCents: 79_900, swatches: { color: '#FFFFFF' } },
          ),
        ],
        { specs: { screen_size: 6.1, wireless: false } },
      );

      const created = (await api.post('/products').send(body).expect(201)).body as AdminProduct;

      expect(created).toMatchObject({
        status: 'DRAFT',
        publishedAt: null,
        brand: { id: brand.id },
        category: { id: category.id },
        specs: { screen_size: 6.1, wireless: false },
      });
      expect(created.slug).toMatch(/^casque-[a-f0-9]{8}$/);
      expect(created.variants).toHaveLength(2);
      expect(created.variants[0]).toMatchObject({
        ean: '3760123456789',
        priceCents: 59_900,
        compareAtPriceCents: 69_900,
        stockAvailable: 10,
        attributes: { ram_gb: 8, color: 'Noir' },
        swatches: { color: '#111111' },
      });
      expect(created.variants[1].swatches).toEqual({ color: '#ffffff' });
      const [row] = await testApp.db.select().from(products).where(eq(products.id, created.id));
      expect(row).toMatchObject({ minPriceCents: 59_900, maxCompareAtCents: 69_900 });
      expect(row.searchText).toContain(body.name);
      expect(row.searchText).toContain(brand.name);
      const movements = await testApp.db
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.variantId, created.variants[0].id));
      expect(movements).toMatchObject([
        { delta: 10, type: 'RECEIPT', reason: 'Stock initial', actorUserId: adminId },
      ]);
      expect(await stockMismatches(testApp.db.$client)).toEqual([]);
    });

    it('stays hidden from the public until it is ACTIVE', async () => {
      const created = await create([variant()]);
      await testApp.getJson(`/products/${created.slug}`, 404);

      await api.post(`/products/${created.id}/status`).send({ status: 'ACTIVE' }).expect(200);

      await testApp.getJson(`/products/${created.slug}`, 200);
      await api.post(`/products/${created.id}/status`).send({ status: 'ARCHIVED' }).expect(200);
      await testApp.getJson(`/products/${created.slug}`, 404);
    });

    it.each([
      ['an unknown spec', { specs: { nope: 1 } }],
      ['a spec of the wrong type', { specs: { screen_size: 'grand' } }],
      ['an axis given as a spec', { specs: { ram_gb: 8 } }],
      ['an unknown brand', { brandId: 'b0b0b0b0-0000-4000-8000-000000000000' }],
      ['an unknown category', { categoryId: 'b0b0b0b0-0000-4000-8000-000000000000' }],
      ['an ENUM value out of the list', { variants: [variant({ ram_gb: 8, color: 'Rouge' })] }],
      ['an axis of the wrong type', { variants: [variant({ ram_gb: 'huit', color: 'Noir' })] }],
      [
        'a variant missing an axis',
        { variants: [variant({ ram_gb: 8, color: 'Noir' }), variant({ ram_gb: 16 })] },
      ],
      [
        'two variants with the same combination',
        {
          variants: [variant({ ram_gb: 8, color: 'Noir' }), variant({ ram_gb: 8, color: 'Noir' })],
        },
      ],
      [
        'a swatch for an axis the variant does not have',
        { variants: [variant({ ram_gb: 8 }, { swatches: { color: '#000000' } })] },
      ],
      ['no variant', { variants: [] }],
    ])('refuses %s with 400 and creates nothing', async (_name, change) => {
      const body = { ...productBody([variant()]), ...change };

      await api.post('/products').send(body).expect(400);

      const found = await testApp.db.select().from(products).where(eq(products.name, body.name));
      expect(found).toEqual([]);
    });

    it('refuses an ACTIVE product without an active variant', async () => {
      const response = await api
        .post('/products')
        .send(productBody([variant({}, { isActive: false })], { status: 'ACTIVE' }))
        .expect(409);

      expect(response.body).toMatchObject({ code: 'CONFLICT' });
    });

    it('keeps products in leaf categories, in both directions', async () => {
      const parent = (
        await api
          .post('/categories')
          .send({ name: unique('Parent') })
          .expect(201)
      ).body as AdminCategory;
      const child = (
        await api
          .post('/categories')
          .send({ name: unique('Enfant'), parentId: parent.id })
          .expect(201)
      ).body as AdminCategory;
      await api
        .post('/products')
        .send(productBody([variant()], { categoryId: parent.id }))
        .expect(409);

      await api
        .post('/products')
        .send(productBody([variant()], { categoryId: child.id }))
        .expect(201);

      await api
        .post('/categories')
        .send({ name: unique('Petit-enfant'), parentId: child.id })
        .expect(409);
    });

    it('answers 409 for a duplicate SKU or EAN and keeps nothing of the failed product', async () => {
      const existing = await create([variant({}, { ean: '3760000000017' })]);
      const body = productBody([variant({}, { sku: existing.variants[0].sku })]);

      await api.post('/products').send(body).expect(409);
      await api
        .post('/products')
        .send(productBody([variant({}, { ean: '3760000000017' })]))
        .expect(409);

      expect(await testApp.db.select().from(products).where(eq(products.name, body.name))).toEqual(
        [],
      );
      expect(await stockMismatches(testApp.db.$client)).toEqual([]);
    });

    it('gives two products with the same name different slugs', async () => {
      const name = unique('Doublon');
      const first = await create([variant()], { name });
      const second = await create([variant()], { name });

      expect(second.slug).toBe(`${first.slug}-2`);
    });
  });

  describe('GET and PATCH /admin/products', () => {
    it('lists drafts too, filters by status and search, and returns one product', async () => {
      const draft = await create([variant()], { name: unique('Brouillon') });

      const byName = (await api.get(`/products?search=${draft.name}`).expect(200))
        .body as Page<AdminProductSummary>;
      expect(byName.items).toMatchObject([
        { id: draft.id, status: 'DRAFT', variantCount: 1, minPriceCents: 59_900 },
      ]);
      const actives = (await api.get(`/products?status=ACTIVE&search=${draft.name}`).expect(200))
        .body as Page<AdminProductSummary>;
      expect(actives.total).toBe(0);
      await api.get('/products?status=LOST').expect(400);

      const one = (await api.get(`/products/${draft.id}`).expect(200)).body as AdminProduct;
      expect(one.id).toBe(draft.id);
      await api.get('/products/b0b0b0b0-0000-4000-8000-000000000000').expect(404);
    });

    it('updates the text, the slug and the specs, and keeps the search text in step', async () => {
      const created = await create([variant()], { specs: { screen_size: 6.1 } });
      const slug = unique('nouveau-casque');

      const updated = (
        await api
          .patch(`/products/${created.id}`)
          .send({ name: 'Casque Renommé', slug, specs: { wireless: true } })
          .expect(200)
      ).body as AdminProduct;

      expect(updated).toMatchObject({ name: 'Casque Renommé', slug, specs: { wireless: true } });
      const [row] = await testApp.db.select().from(products).where(eq(products.id, created.id));
      expect(row.searchText).toContain('Casque Renommé');
      await api.patch(`/products/${created.id}`).send({}).expect(400);
      await api.patch(`/products/${created.id}`).send({ categoryId: category.id }).expect(400);
      await api
        .patch(`/products/${created.id}`)
        .send({ specs: { nope: 1 } })
        .expect(400);
    });

    it('answers 409 when the new slug is taken', async () => {
      const first = await create([variant()]);
      const second = await create([variant()]);

      await api.patch(`/products/${second.id}`).send({ slug: first.slug }).expect(409);
    });

    it('refuses to delete a brand or a category that has products, and an attribute that products use', async () => {
      await create([variant({ ram_gb: 8, color: 'Noir' })]);
      const attributes = (await api.get(`/categories/${category.id}/attributes`).expect(200))
        .body as { id: string; key: string }[];

      await api.delete(`/brands/${brand.id}`).expect(409);
      await api.delete(`/categories/${category.id}`).expect(409);
      await api
        .delete(`/attributes/${attributes.find((item) => item.key === 'color')?.id}`)
        .expect(409);
      await api
        .patch(`/attributes/${attributes.find((item) => item.key === 'color')?.id}`)
        .send({ enumValues: ['Blanc'] })
        .expect(409);
    });
  });

  describe('POST /admin/products/:id/status', () => {
    it('publishes once, keeps the first publication date, and refuses ACTIVE without an active variant', async () => {
      const created = await create([variant()]);
      const active = (
        await api.post(`/products/${created.id}/status`).send({ status: 'ACTIVE' }).expect(200)
      ).body as AdminProduct;
      expect(active.publishedAt).not.toBeNull();

      await api.post(`/products/${created.id}/status`).send({ status: 'DRAFT' }).expect(200);
      const again = (
        await api.post(`/products/${created.id}/status`).send({ status: 'ACTIVE' }).expect(200)
      ).body as AdminProduct;
      expect(again.publishedAt).toBe(active.publishedAt);

      const empty = await create([variant({}, { isActive: false })]);
      await api.post(`/products/${empty.id}/status`).send({ status: 'ACTIVE' }).expect(409);
      await api.post(`/products/${empty.id}/status`).send({ status: 'PUBLISHED' }).expect(400);
      await api
        .post('/products/b0b0b0b0-0000-4000-8000-000000000000/status')
        .send({ status: 'ACTIVE' })
        .expect(404);
    });
  });

  describe('variants', () => {
    it('adds a variant with its opening stock, once the existing variant has its axes', async () => {
      const created = await create([variant()]);
      const first = created.variants[0];

      await api
        .post(`/products/${created.id}/variants`)
        .send(variant({ ram_gb: 16, color: 'Noir' }))
        .expect(400);
      await api
        .patch(`/variants/${first.id}`)
        .send({ attributes: { ram_gb: 8, color: 'Noir' } })
        .expect(200);
      const updated = (
        await api
          .post(`/products/${created.id}/variants`)
          .send(variant({ ram_gb: 16, color: 'Noir' }, { stock: 4 }))
          .expect(201)
      ).body as AdminProduct;

      expect(updated.variants).toHaveLength(2);
      expect(updated.variants[1]).toMatchObject({
        stockAvailable: 4,
        attributes: { ram_gb: 16, color: 'Noir' },
      });
      expect(await stockMismatches(testApp.db.$client)).toEqual([]);
      await api
        .post(`/products/${created.id}/variants`)
        .send(variant({ ram_gb: 16, color: 'Noir' }))
        .expect(400);
      await api
        .post(`/products/${created.id}/variants`)
        .send(variant({ ram_gb: 32, color: 'Noir' }, { sku: updated.variants[0].sku }))
        .expect(409);
      await api
        .post('/products/b0b0b0b0-0000-4000-8000-000000000000/variants')
        .send(variant())
        .expect(404);
    });

    it('changes the price and the SKU, and keeps the product prices in step', async () => {
      const created = await create([
        variant({ ram_gb: 8, color: 'Noir' }),
        variant({ ram_gb: 16, color: 'Noir' }, { priceCents: 79_900 }),
      ]);
      const [cheap, dear] = created.variants;

      const updated = (
        await api
          .patch(`/variants/${dear.id}`)
          .send({ priceCents: 39_900, compareAtPriceCents: 49_900, sku: 'NEW-SKU-1' })
          .expect(200)
      ).body as AdminProduct;

      expect(updated.variants.find((item) => item.id === dear.id)).toMatchObject({
        priceCents: 39_900,
        compareAtPriceCents: 49_900,
        sku: 'NEW-SKU-1',
      });
      const [row] = await testApp.db.select().from(products).where(eq(products.id, created.id));
      expect(row).toMatchObject({ minPriceCents: 39_900, maxCompareAtCents: 49_900 });
      await api
        .patch(`/variants/${cheap.id}`)
        .send({ priceCents: 50_000, compareAtPriceCents: 40_000 })
        .expect(400);
      await api.patch(`/variants/${cheap.id}`).send({ priceCents: 70_000 }).expect(200);
      await api.patch(`/variants/${dear.id}`).send({ priceCents: 60_000 }).expect(400);
      await api.patch(`/variants/${dear.id}`).send({ compareAtPriceCents: null }).expect(200);
      await api.patch(`/variants/${dear.id}`).send({}).expect(400);
      await api.patch(`/variants/${dear.id}`).send({ sku: cheap.sku }).expect(409);
      await api
        .patch('/variants/b0b0b0b0-0000-4000-8000-000000000000')
        .send({ priceCents: 1000 })
        .expect(404);
    });

    it('does not let the stock change through the variant', async () => {
      const created = await create([variant()]);

      const response = await api
        .patch(`/variants/${created.variants[0].id}`)
        .send({ stockAvailable: 999 })
        .expect(400);

      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('deactivates a variant, but not the last active one of an ACTIVE product', async () => {
      const created = await create([
        variant({ ram_gb: 8, color: 'Noir' }),
        variant({ ram_gb: 16, color: 'Noir' }, { priceCents: 79_900 }),
      ]);
      await api.post(`/products/${created.id}/status`).send({ status: 'ACTIVE' }).expect(200);
      const [cheap, dear] = created.variants;

      await api.patch(`/variants/${cheap.id}`).send({ isActive: false }).expect(200);
      const [row] = await testApp.db.select().from(products).where(eq(products.id, created.id));
      expect(row.minPriceCents).toBe(79_900);
      const response = await api
        .patch(`/variants/${dear.id}`)
        .send({ isActive: false })
        .expect(409);
      expect(response.body).toMatchObject({ code: 'CONFLICT' });
      await api.patch(`/variants/${cheap.id}`).send({ isActive: true }).expect(200);
    });
  });

  describe('stock', () => {
    it('receives and adjusts stock, writing every change to the history, newest first', async () => {
      const created = await create([variant({}, { stock: 3 })]);
      const id = created.variants[0].id;

      const received = (
        await api
          .post(`/variants/${id}/stock`)
          .send({ type: 'RECEIPT', quantity: 7, reason: 'Livraison fournisseur' })
          .expect(200)
      ).body as { variantId: string; stockAvailable: number };
      const adjusted = (
        await api
          .post(`/variants/${id}/stock`)
          .send({ type: 'ADJUSTMENT', delta: -4, reason: 'Casse' })
          .expect(200)
      ).body as { variantId: string; stockAvailable: number };

      expect(received).toEqual({ variantId: id, stockAvailable: 10 });
      expect(adjusted).toEqual({ variantId: id, stockAvailable: 6 });
      const history = (await api.get(`/variants/${id}/stock-movements`).expect(200))
        .body as Page<StockMovement>;
      expect(history.total).toBe(3);
      expect(history.items.map((item) => [item.type, item.delta, item.reason])).toEqual([
        ['ADJUSTMENT', -4, 'Casse'],
        ['RECEIPT', 7, 'Livraison fournisseur'],
        ['RECEIPT', 3, 'Stock initial'],
      ]);
      expect(history.items[0].actorUserId).toBe(adminId);
      const paged = (await api.get(`/variants/${id}/stock-movements?pageSize=1&page=2`).expect(200))
        .body as Page<StockMovement>;
      expect(paged.items).toHaveLength(1);
      expect(await stockMismatches(testApp.db.$client)).toEqual([]);
    });

    it('refuses an adjustment that makes the stock negative, and changes nothing', async () => {
      const created = await create([variant({}, { stock: 2 })]);
      const id = created.variants[0].id;

      const response = await api
        .post(`/variants/${id}/stock`)
        .send({ type: 'ADJUSTMENT', delta: -3, reason: 'Erreur' })
        .expect(409);

      expect(response.body).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
      expect((await api.get(`/variants/${id}/stock-movements`).expect(200)).body).toMatchObject({
        total: 1,
      });
    });

    it.each([
      ['an adjustment without a reason', { type: 'ADJUSTMENT', delta: -1 }],
      ['an adjustment of zero', { type: 'ADJUSTMENT', delta: 0, reason: 'x' }],
      ['a receipt of zero', { type: 'RECEIPT', quantity: 0 }],
      ['a fractional receipt', { type: 'RECEIPT', quantity: 1.5 }],
      ['a movement type of the system', { type: 'RESERVE', quantity: 1 }],
    ])('refuses %s', async (_name, body) => {
      const created = await create([variant()]);

      await api.post(`/variants/${created.variants[0].id}/stock`).send(body).expect(400);
    });

    it('answers 404 for an unknown variant', async () => {
      const id = 'b0b0b0b0-0000-4000-8000-000000000000';
      await api.post(`/variants/${id}/stock`).send({ type: 'RECEIPT', quantity: 1 }).expect(404);
      await api.get(`/variants/${id}/stock-movements`).expect(404);
    });

    it('lists the variants on sale, and only the low ones with lowStock=true, emptiest first', async () => {
      const created = await create([
        variant({ ram_gb: 8, color: 'Noir' }, { stock: 0 }),
        variant({ ram_gb: 16, color: 'Noir' }, { stock: 5 }),
        variant({ ram_gb: 32, color: 'Noir' }, { stock: 6 }),
      ]);
      const ids = created.variants.map((item) => item.id);
      const inactive = await create([variant({}, { stock: 1, isActive: false })]);

      const low = (await api.get('/inventory?lowStock=true&pageSize=100').expect(200))
        .body as Page<InventoryRow>;
      const all = (await api.get('/inventory?pageSize=100').expect(200)).body as Page<InventoryRow>;

      const lowIds = low.items.map((item) => item.variantId);
      expect(lowIds).toEqual(expect.arrayContaining([ids[0], ids[1]]));
      expect(lowIds).not.toContain(ids[2]);
      expect(lowIds).not.toContain(inactive.variants[0].id);
      expect(lowIds.indexOf(ids[0])).toBeLessThan(lowIds.indexOf(ids[1]));
      expect(low.items.every((item) => item.stockAvailable <= 5)).toBe(true);
      expect(all.total).toBeGreaterThan(low.total);
      expect(typeof low.items[0].productName).toBe('string');
      expect(typeof low.items[0].sku).toBe('string');
      await api.get('/inventory?lowStock=maybe').expect(400);
    });
  });
});
