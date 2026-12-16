import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { atLeastOneField, NOTHING_TO_UPDATE, slugField } from './fields';

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: slugField.optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  parentId: z.uuid().nullable().optional(),
  position: z.int().min(0).max(10_000).optional(),
  isActive: z.boolean().optional(),
});
export const updateCategorySchema = createCategorySchema
  .partial()
  .refine(atLeastOneField, NOTHING_TO_UPDATE);

export class CreateCategoryBody extends createZodDto(createCategorySchema) {}
export class UpdateCategoryBody extends createZodDto(updateCategorySchema) {}
