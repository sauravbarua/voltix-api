import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import type { Transaction } from '../../database/transaction.type';
import {
  attributeDefinitions,
  brands,
  categories,
  productAttributeValues,
  productVariants,
  products,
} from '../../database/schema';
import { InventoryService } from '../inventory/inventory.service';
import type { AdminProduct, AdminProductSummary, Page } from './admin-catalog.types';
import { AdminProductReader } from './admin-product.reader';
import { canonical, checkVariantSet, type DefinitionRow, toValueRows } from './attribute-values';
import { conflict, invalid, orConflict } from './or-conflict';
import type { CreateProductBody, ListProductsQuery, UpdateProductBody } from './product.body';
import { refreshPricing } from './product-pricing';
import { firstFreeSlug } from './slug';
import { insertVariant } from './variant-insert';

const DUPLICATE = 'A product, SKU or EAN with this value already exists';

export const searchTextOf = (parts: {
  name: string;
  brand: string;
  category: string;
  shortDescription: string;
}): string => [parts.name, parts.brand, parts.category, parts.shortDescription].join(' ');

export async function definitionsOf(tx: Transaction, categoryId: string): Promise<DefinitionRow[]> {
  return tx
    .select({
      id: attributeDefinitions.id,
      key: attributeDefinitions.key,
      type: attributeDefinitions.type,
      scope: attributeDefinitions.scope,
      enumValues: attributeDefinitions.enumValues,
    })
    .from(attributeDefinitions)
    .where(eq(attributeDefinitions.categoryId, categoryId));
}

@Injectable()
export class ProductsAdminService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly inventory: InventoryService,
    private readonly reader: AdminProductReader,
  ) {}

  async list(query: ListProductsQuery): Promise<Page<AdminProductSummary>> {
    const pattern = query.search ? `%${query.search.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const where = and(
      query.status ? eq(products.status, query.status) : undefined,
      query.categoryId ? eq(products.categoryId, query.categoryId) : undefined,
      pattern ? or(ilike(products.name, pattern), ilike(products.slug, pattern)) : undefined,
    );
    const [[{ total }], rows] = await Promise.all([
      this.db.select({ total: count() }).from(products).where(where),
      this.db
        .select({
          id: products.id,
          slug: products.slug,
          name: products.name,
          status: products.status,
          brand: { id: brands.id, name: brands.name },
          category: { id: categories.id, name: categories.name },
          minPriceCents: products.minPriceCents,
          variantCount: sql<number>`(select count(*)::int from product_variants where product_variants.product_id = products.id)`,
          updatedAt: products.updatedAt,
        })
        .from(products)
        .innerJoin(brands, eq(brands.id, products.brandId))
        .innerJoin(categories, eq(categories.id, products.categoryId))
        .where(where)
        .orderBy(desc(products.updatedAt), desc(products.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  get(id: string): Promise<AdminProduct> {
    return this.reader.get(id);
  }

  /** The product, its spec values, its variants with their axes and their opening stock: all or nothing. */
  async create(actorUserId: string, input: CreateProductBody): Promise<AdminProduct> {
    const id = await orConflict(DUPLICATE, () =>
      this.db.transaction(async (tx) => {
        const [brand] = await tx.select().from(brands).where(eq(brands.id, input.brandId));
        if (!brand) throw invalid('The brand does not exist');
        const category = await this.leafCategory(tx, input.categoryId);
        const definitions = await definitionsOf(tx, category.id);

        const specs = toValueRows(definitions, 'PRODUCT', input.specs);
        const variants = input.variants.map((variant) => ({
          input: variant,
          values: toValueRows(definitions, 'VARIANT', variant.attributes),
        }));
        const axisKeys = definitions
          .filter((definition) => definition.scope === 'VARIANT')
          .map((definition) => definition.key);
        checkVariantSet(
          axisKeys,
          input.variants.map((variant) => ({
            ref: variant.sku,
            values: Object.fromEntries(
              Object.entries(variant.attributes).map(([key, value]) => [key, canonical(value)]),
            ),
          })),
        );
        if (input.status === 'ACTIVE' && !input.variants.some((variant) => variant.isActive)) {
          throw conflict('An ACTIVE product needs at least one active variant');
        }

        const slug =
          input.slug ??
          (await firstFreeSlug(input.name, (candidate) => this.slugTaken(tx, candidate)));
        const [product] = await tx
          .insert(products)
          .values({
            brandId: brand.id,
            categoryId: category.id,
            name: input.name,
            slug,
            shortDescription: input.shortDescription,
            description: input.description,
            status: input.status,
            searchText: searchTextOf({ ...input, brand: brand.name, category: category.name }),
            publishedAt: input.status === 'ACTIVE' ? new Date() : null,
          })
          .returning({ id: products.id });

        if (specs.length > 0)
          await tx
            .insert(productAttributeValues)
            .values(specs.map((spec) => ({ productId: product.id, ...spec })));
        for (const [index, variant] of variants.entries()) {
          await insertVariant(
            tx,
            this.inventory,
            product.id,
            variant.input,
            variant.values,
            definitions,
            index,
            actorUserId,
          );
        }
        await refreshPricing(tx, product.id);
        return product.id;
      }),
    );
    return this.reader.get(id);
  }

  async update(id: string, input: UpdateProductBody): Promise<AdminProduct> {
    await orConflict(DUPLICATE, () =>
      this.db.transaction(async (tx) => {
        const [current] = await tx.select().from(products).where(eq(products.id, id)).for('update');
        if (!current) throw AppError.notFound('Product not found');

        const brand = input.brandId
          ? (await tx.select().from(brands).where(eq(brands.id, input.brandId)))[0]
          : undefined;
        if (input.brandId && !brand) throw invalid('The brand does not exist');

        if (input.specs) {
          const definitions = await definitionsOf(tx, current.categoryId);
          const specs = toValueRows(definitions, 'PRODUCT', input.specs);
          await tx.delete(productAttributeValues).where(eq(productAttributeValues.productId, id));
          if (specs.length > 0)
            await tx
              .insert(productAttributeValues)
              .values(specs.map((spec) => ({ productId: id, ...spec })));
        }

        const searchChanged =
          input.name !== undefined || input.shortDescription !== undefined || brand !== undefined;
        const [currentBrand] = searchChanged
          ? await tx
              .select()
              .from(brands)
              .where(eq(brands.id, brand?.id ?? current.brandId))
          : [];
        const [category] = searchChanged
          ? await tx.select().from(categories).where(eq(categories.id, current.categoryId))
          : [];
        await tx
          .update(products)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(brand ? { brandId: brand.id } : {}),
            ...(input.shortDescription !== undefined
              ? { shortDescription: input.shortDescription }
              : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(currentBrand && category
              ? {
                  searchText: searchTextOf({
                    name: input.name ?? current.name,
                    brand: currentBrand.name,
                    category: category.name,
                    shortDescription: input.shortDescription ?? current.shortDescription,
                  }),
                }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(products.id, id));
      }),
    );
    return this.reader.get(id);
  }

  /** DRAFT, ACTIVE or ARCHIVED. A product goes ACTIVE only with a variant to sell, and keeps its first publication date. */
  async setStatus(id: string, status: AdminProduct['status']): Promise<AdminProduct> {
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.id, id))
        .for('update');
      if (!current) throw AppError.notFound('Product not found');
      if (status === 'ACTIVE') {
        const [{ active }] = await tx
          .select({ active: count() })
          .from(productVariants)
          .where(and(eq(productVariants.productId, id), eq(productVariants.isActive, true)));
        if (active === 0) throw conflict('An ACTIVE product needs at least one active variant');
      }
      await tx
        .update(products)
        .set({
          status,
          ...(status === 'ACTIVE'
            ? { publishedAt: sql`coalesce(${products.publishedAt}, now())` }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(products.id, id));
    });
    return this.reader.get(id);
  }

  /** Products belong to a leaf category, and the category decides which specs and axes exist. */
  private async leafCategory(
    tx: Transaction,
    categoryId: string,
  ): Promise<typeof categories.$inferSelect> {
    const [category] = await tx.select().from(categories).where(eq(categories.id, categoryId));
    if (!category) throw invalid('The category does not exist');
    const [child] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.parentId, categoryId))
      .limit(1);
    if (child)
      throw conflict('Products belong to leaf categories: this category has subcategories');
    return category;
  }

  private async slugTaken(tx: Transaction, slug: string): Promise<boolean> {
    const [found] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, slug));
    return found !== undefined;
  }
}
