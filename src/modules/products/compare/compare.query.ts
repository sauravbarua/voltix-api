import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { MAX_COMPARE } from './compare-rows';

const slugs = z
  .string()
  .transform((value) => [
    ...new Set(
      value
        .split(',')
        .map((slug) => slug.trim())
        .filter(Boolean),
    ),
  ])
  .pipe(z.array(z.string().max(100)).min(2).max(MAX_COMPARE));

export const compareQuerySchema = z.object({ slugs });

export class CompareQuery extends createZodDto(compareQuerySchema) {}
