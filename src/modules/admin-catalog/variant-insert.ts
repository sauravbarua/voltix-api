import { productVariants, variantAttributeValues } from '../../database/schema';
import type { Transaction } from '../../database/transaction.type';
import { InventoryService } from '../inventory/inventory.service';
import type { AttributeValue } from './admin-catalog.types';
import type { DefinitionRow, ValueRow } from './attribute-values';
import { invalid } from './or-conflict';
import type { CreateVariantBody } from './product.body';

/** The rows of a variant's axis values, with the colour swatch of the axes that have one. */
export function axisRows(
  variantId: string,
  values: ValueRow[],
  input: { attributes: Record<string, AttributeValue>; swatches: Record<string, string> },
  definitions: DefinitionRow[],
): (typeof variantAttributeValues.$inferInsert)[] {
  for (const key of Object.keys(input.swatches)) {
    if (!(key in input.attributes))
      throw invalid(`A swatch is for an axis the variant has: ${key}`);
  }
  const keyOf = new Map(definitions.map((definition) => [definition.id, definition.key]));
  return values.map((value) => ({
    variantId,
    ...value,
    swatchHex: input.swatches[keyOf.get(value.attributeDefinitionId) ?? '']?.toLowerCase() ?? null,
  }));
}

/**
 * Inserts one variant with its axis values, and its opening stock as a RECEIPT movement in the same
 * transaction. The stock goes through InventoryService: it is the only code that changes it.
 */
export async function insertVariant(
  tx: Transaction,
  inventory: InventoryService,
  productId: string,
  input: CreateVariantBody,
  values: ValueRow[],
  definitions: DefinitionRow[],
  defaultPosition: number,
  actorUserId: string,
): Promise<void> {
  const [variant] = await tx
    .insert(productVariants)
    .values({
      productId,
      sku: input.sku,
      ean: input.ean ?? null,
      priceCents: input.priceCents,
      compareAtPriceCents: input.compareAtPriceCents ?? null,
      isActive: input.isActive,
      position: input.position ?? defaultPosition,
    })
    .returning({ id: productVariants.id });

  const rows = axisRows(variant.id, values, input, definitions);
  if (rows.length > 0) await tx.insert(variantAttributeValues).values(rows);
  if (input.stock > 0) {
    await inventory.receiveIn(variant.id, input.stock, tx, {
      reason: 'Stock initial',
      actorUserId,
    });
  }
}
