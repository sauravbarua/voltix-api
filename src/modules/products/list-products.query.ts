import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

// Phase 4 adds `relevance`, which is only valid together with `q`.
export const LISTING_SORTS = ['newest', 'price_asc', 'price_desc', 'rating_desc'] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];

const slugList = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((slug) => slug.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string().max(100)).max(20));

export const listProductsQuerySchema = z.object({
  category: z.string().min(1).max(100).optional(),
  brand: slugList.optional(),
  sort: z.enum(LISTING_SORTS).default('newest'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
});

export class ListProductsQuery extends createZodDto(listProductsQuerySchema) {}
