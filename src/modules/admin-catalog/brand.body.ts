import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { atLeastOneField, NOTHING_TO_UPDATE, slugField } from './fields';

const fields = {
  name: z.string().trim().min(1).max(100),
  slug: slugField,
  description: z.string().trim().max(2000).nullable(),
};

export const createBrandSchema = z.object({
  name: fields.name,
  slug: fields.slug.optional(),
  description: fields.description.optional(),
});
export const updateBrandSchema = createBrandSchema
  .partial()
  .refine(atLeastOneField, NOTHING_TO_UPDATE);

export class CreateBrandBody extends createZodDto(createBrandSchema) {}
export class UpdateBrandBody extends createZodDto(updateBrandSchema) {}
