import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const LISTING_SORTS = [
  'relevance',
  'newest',
  'price_asc',
  'price_desc',
  'rating_desc',
] as const;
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

const optionalInt = (min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).optional();

// Only `true` turns a flag on; `false` or an absent flag means no filter.
const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => (value === 'true' ? true : undefined));

const MAX_PRICE_CENTS = 100_000_000;

/**
 * Spec filters (`attr[key]=...`) are not listed here: their keys depend on the category,
 * so the schema keeps unknown keys and `parseAttrParams` reads them.
 */
export const listProductsQuerySchema = z
  .looseObject({
    category: z.string().min(1).max(100).optional(),
    brand: slugList.optional(),
    q: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((value) => value || undefined),
    minPrice: optionalInt(0, MAX_PRICE_CENTS),
    maxPrice: optionalInt(0, MAX_PRICE_CENTS),
    inStock: flag,
    onSale: flag,
    minRating: optionalInt(1, 5),
    // Defaults to relevance when there is a search text, newest otherwise.
    sort: z.enum(LISTING_SORTS).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(48).default(24),
  })
  .refine((query) => query.sort !== 'relevance' || query.q !== undefined, {
    message: 'sort=relevance needs a search text (q)',
    path: ['sort'],
  })
  .refine(
    (query) =>
      query.minPrice === undefined ||
      query.maxPrice === undefined ||
      query.minPrice <= query.maxPrice,
    { message: 'minPrice must not be greater than maxPrice', path: ['minPrice'] },
  );

export class ListProductsQuery extends createZodDto(listProductsQuerySchema) {}
