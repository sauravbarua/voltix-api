import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { atLeastOneField, keyField, NOTHING_TO_UPDATE, pageFields, slugField } from './fields';

const attributeValue = z.union([
  z.string().trim().min(1).max(200),
  z.number().finite(),
  z.boolean(),
]);
const attributes = z.record(keyField, attributeValue);
const swatches = z.record(
  keyField,
  z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour such as #1a2b3c'),
);

const MAX_PRICE_CENTS = 10_000_000;
const variantFields = {
  sku: z.string().trim().min(1).max(64),
  ean: z.string().regex(/^(\d{8}|\d{13})$/, '8 or 13 digits'),
  priceCents: z.int().min(1).max(MAX_PRICE_CENTS),
  compareAtPriceCents: z.int().min(1).max(MAX_PRICE_CENTS),
  isActive: z.boolean(),
  position: z.int().min(0).max(1000),
  attributes,
  swatches,
};
const compareAbovePrice = (value: {
  priceCents?: number | undefined;
  compareAtPriceCents?: number | null | undefined;
}) =>
  value.priceCents === undefined ||
  value.compareAtPriceCents === undefined ||
  value.compareAtPriceCents === null ||
  value.compareAtPriceCents > value.priceCents;
const COMPARE_MESSAGE = 'compareAtPriceCents must be above priceCents';

/** `stock` is only the opening stock: it becomes a RECEIPT movement. Later changes use the stock route. */
export const createVariantSchema = z
  .object({
    sku: variantFields.sku,
    ean: variantFields.ean.optional(),
    priceCents: variantFields.priceCents,
    compareAtPriceCents: variantFields.compareAtPriceCents.optional(),
    stock: z.int().min(0).max(1_000_000).default(0),
    isActive: variantFields.isActive.default(true),
    position: variantFields.position.optional(),
    attributes: variantFields.attributes.default({}),
    swatches: variantFields.swatches.default({}),
  })
  .refine(compareAbovePrice, { message: COMPARE_MESSAGE, path: ['compareAtPriceCents'] });

export const updateVariantSchema = z
  .object({
    sku: variantFields.sku,
    ean: variantFields.ean.nullable(),
    priceCents: variantFields.priceCents,
    compareAtPriceCents: variantFields.compareAtPriceCents.nullable(),
    isActive: variantFields.isActive,
    position: variantFields.position,
    attributes: variantFields.attributes,
    swatches: variantFields.swatches,
  })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_UPDATE)
  .refine(compareAbovePrice, { message: COMPARE_MESSAGE, path: ['compareAtPriceCents'] })
  // The swatches describe the axis values: they travel with them.
  .refine((value) => value.swatches === undefined || value.attributes !== undefined, {
    message: 'swatches are sent together with attributes',
    path: ['swatches'],
  });

const productStatus = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']);

export const createProductSchema = z.object({
  brandId: z.uuid(),
  categoryId: z.uuid(),
  name: z.string().trim().min(1).max(200),
  slug: slugField.optional(),
  shortDescription: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(10_000),
  status: productStatus.default('DRAFT'),
  specs: attributes.default({}),
  variants: z.array(createVariantSchema).min(1).max(50),
});

/** The category cannot change: the specs and the axes belong to it. */
export const updateProductSchema = z
  .object({
    name: createProductSchema.shape.name,
    slug: slugField,
    brandId: z.uuid(),
    shortDescription: createProductSchema.shape.shortDescription,
    description: createProductSchema.shape.description,
    specs: attributes,
  })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_UPDATE);

export const productStatusSchema = z.object({ status: productStatus });

export const listProductsSchema = z.object({
  ...pageFields,
  status: productStatus.optional(),
  categoryId: z.uuid().optional(),
  search: z.string().trim().max(100).optional(),
});

export const productImageDataSchema = z.object({
  alt: z.string().trim().min(1).max(200),
  position: z.int().min(0).max(1000).optional(),
  variantId: z.uuid().optional(),
});

export class CreateProductBody extends createZodDto(createProductSchema) {}
export class UpdateProductBody extends createZodDto(updateProductSchema) {}
export class ProductStatusBody extends createZodDto(productStatusSchema) {}
export class ListProductsQuery extends createZodDto(listProductsSchema) {}
export class CreateVariantBody extends createZodDto(createVariantSchema) {}
export class UpdateVariantBody extends createZodDto(updateVariantSchema) {}
