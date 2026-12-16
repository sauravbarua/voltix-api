import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { atLeastOneField, keyField, NOTHING_TO_UPDATE } from './fields';

const enumValues = z.array(z.string().trim().min(1).max(60)).min(1).max(50);

export const createAttributeSchema = z
  .object({
    key: keyField,
    label: z.string().trim().min(1).max(100),
    type: z.enum(['NUMBER', 'TEXT', 'BOOLEAN', 'ENUM']),
    scope: z.enum(['PRODUCT', 'VARIANT']),
    groupLabel: z.string().trim().min(1).max(100),
    unit: z.string().trim().min(1).max(20).nullable().optional(),
    isFilterable: z.boolean().default(false),
    isComparable: z.boolean().default(false),
    isHighlight: z.boolean().default(false),
    position: z.int().min(0).max(10_000).default(0),
    enumValues: enumValues.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'ENUM' && !value.enumValues) {
      ctx.addIssue({
        code: 'custom',
        path: ['enumValues'],
        message: 'an ENUM attribute needs its list of values',
      });
    }
    if (value.type !== 'ENUM' && value.enumValues) {
      ctx.addIssue({
        code: 'custom',
        path: ['enumValues'],
        message: 'only an ENUM attribute has a list of values',
      });
    }
    if (value.enumValues && new Set(value.enumValues).size !== value.enumValues.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['enumValues'],
        message: 'the values must be different',
      });
    }
  });

/** The key, the type and the scope never change: the values already stored depend on them. */
export const updateAttributeSchema = z
  .object({
    label: z.string().trim().min(1).max(100),
    groupLabel: z.string().trim().min(1).max(100),
    unit: z.string().trim().min(1).max(20).nullable(),
    isFilterable: z.boolean(),
    isComparable: z.boolean(),
    isHighlight: z.boolean(),
    position: z.int().min(0).max(10_000),
    enumValues,
  })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_UPDATE);

export class CreateAttributeBody extends createZodDto(createAttributeSchema) {}
export class UpdateAttributeBody extends createZodDto(updateAttributeSchema) {}
