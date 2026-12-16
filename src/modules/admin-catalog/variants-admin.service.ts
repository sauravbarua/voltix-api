import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, eq, ne } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import type { Transaction } from '../../database/transaction.type';
import {
  attributeDefinitions,
  productVariants,
  products,
  variantAttributeValues,
} from '../../database/schema';
import { rawValue } from '../catalog/spec-format';
import { InventoryService } from '../inventory/inventory.service';
import type { AdminProduct } from './admin-catalog.types';
import { AdminProductReader } from './admin-product.reader';
import {
  canonical,
  checkVariantSet,
  type DefinitionRow,
  toValueRows,
  type VariantValues,
} from './attribute-values';
import { conflict, invalid, orConflict } from './or-conflict';
import type { CreateVariantBody, UpdateVariantBody } from './product.body';
import { refreshPricing } from './product-pricing';
import { definitionsOf } from './products-admin.service';
import { axisRows, insertVariant } from './variant-insert';

const DUPLICATE = 'A SKU or EAN with this value already exists';

const axisKeysOf = (definitions: DefinitionRow[]) =>
  definitions
    .filter((definition) => definition.scope === 'VARIANT')
    .map((definition) => definition.key);

@Injectable()
export class VariantsAdminService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly inventory: InventoryService,
    private readonly reader: AdminProductReader,
  ) {}

  /** A new variant of an existing product, with its opening stock. The whole set of variants is checked again. */
  async add(
    actorUserId: string,
    productId: string,
    input: CreateVariantBody,
  ): Promise<AdminProduct> {
    await orConflict(DUPLICATE, () =>
      this.db.transaction(async (tx) => {
        const product = await this.lockProduct(tx, productId);
        const definitions = await definitionsOf(tx, product.categoryId);
        const values = toValueRows(definitions, 'VARIANT', input.attributes);
        const others = await this.variantValues(tx, productId);
        checkVariantSet(axisKeysOf(definitions), [
          ...others,
          { ref: input.sku, values: this.canonicalValues(input.attributes) },
        ]);
        await insertVariant(
          tx,
          this.inventory,
          productId,
          input,
          values,
          definitions,
          others.length,
          actorUserId,
        );
        await refreshPricing(tx, productId);
      }),
    );
    return this.reader.get(productId);
  }

  /** Price, SKU, EAN, position, axes, and activation. The stock changes only through the stock route. */
  async update(variantId: string, input: UpdateVariantBody): Promise<AdminProduct> {
    const productId = await orConflict(DUPLICATE, () =>
      this.db.transaction(async (tx) => {
        const [found] = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.id, variantId));
        if (!found) throw AppError.notFound('Variant not found');
        const product = await this.lockProduct(tx, found.productId);

        const price = input.priceCents ?? found.priceCents;
        const compareAt =
          input.compareAtPriceCents === undefined
            ? found.compareAtPriceCents
            : input.compareAtPriceCents;
        if (compareAt !== null && compareAt <= price)
          throw invalid('compareAtPriceCents must be above priceCents');

        if (input.isActive === false && found.isActive && product.status === 'ACTIVE') {
          const [{ others }] = await tx
            .select({ others: count() })
            .from(productVariants)
            .where(
              and(
                eq(productVariants.productId, product.id),
                eq(productVariants.isActive, true),
                ne(productVariants.id, variantId),
              ),
            );
          if (others === 0)
            throw conflict('The last active variant of an ACTIVE product cannot be deactivated');
        }

        if (input.attributes !== undefined) {
          const definitions = await definitionsOf(tx, product.categoryId);
          const values = toValueRows(definitions, 'VARIANT', input.attributes);
          const siblings = (await this.variantValues(tx, product.id)).filter(
            (variant) => variant.id !== variantId,
          );
          checkVariantSet(axisKeysOf(definitions), [
            ...siblings,
            { ref: input.sku ?? found.sku, values: this.canonicalValues(input.attributes) },
          ]);
          await tx
            .delete(variantAttributeValues)
            .where(eq(variantAttributeValues.variantId, variantId));
          const rows = axisRows(
            variantId,
            values,
            { attributes: input.attributes, swatches: input.swatches ?? {} },
            definitions,
          );
          if (rows.length > 0) await tx.insert(variantAttributeValues).values(rows);
        }

        await tx
          .update(productVariants)
          .set({
            ...(input.sku !== undefined ? { sku: input.sku } : {}),
            ...(input.ean !== undefined ? { ean: input.ean } : {}),
            ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
            ...(input.compareAtPriceCents !== undefined
              ? { compareAtPriceCents: input.compareAtPriceCents }
              : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.position !== undefined ? { position: input.position } : {}),
            updatedAt: new Date(),
          })
          .where(eq(productVariants.id, variantId));
        await refreshPricing(tx, product.id);
        return product.id;
      }),
    );
    return this.reader.get(productId);
  }

  /** Locks the product row: variant changes and status changes of one product line up behind each other. */
  private async lockProduct(tx: Transaction, productId: string) {
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .for('update');
    if (!product) throw AppError.notFound('Product not found');
    return product;
  }

  private canonicalValues(attributes: CreateVariantBody['attributes']): Record<string, string> {
    return Object.fromEntries(
      Object.entries(attributes).map(([key, value]) => [key, canonical(value)]),
    );
  }

  /** Every variant of the product with its axis values, keyed by the attribute key. */
  private async variantValues(
    tx: Transaction,
    productId: string,
  ): Promise<(VariantValues & { id: string })[]> {
    const variants = await tx
      .select({ id: productVariants.id, sku: productVariants.sku })
      .from(productVariants)
      .where(eq(productVariants.productId, productId))
      .orderBy(asc(productVariants.position), asc(productVariants.id));
    const axes = await tx
      .select({ key: attributeDefinitions.key, values: variantAttributeValues })
      .from(variantAttributeValues)
      .innerJoin(productVariants, eq(productVariants.id, variantAttributeValues.variantId))
      .innerJoin(
        attributeDefinitions,
        eq(attributeDefinitions.id, variantAttributeValues.attributeDefinitionId),
      )
      .where(eq(productVariants.productId, productId));
    return variants.map((variant) => ({
      id: variant.id,
      ref: variant.sku,
      values: Object.fromEntries(
        axes
          .filter((axis) => axis.values.variantId === variant.id)
          .map((axis) => [axis.key, rawValue(axis.values)]),
      ),
    }));
  }
}
