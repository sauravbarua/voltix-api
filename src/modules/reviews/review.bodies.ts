import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const fields = {
  rating: z.int().min(1).max(5),
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(2000),
};

export const createReviewSchema = z.object(fields);
export const updateReviewSchema = z
  .object(fields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field to update');

export const REVIEW_SORTS = ['newest', 'oldest', 'rating_desc', 'rating_asc'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

const pageFields = (defaultSize: number, maxSize: number) => ({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(maxSize).default(defaultSize),
});

export const listReviewsSchema = z.object({
  sort: z.enum(REVIEW_SORTS).default('newest'),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  ...pageFields(10, 50),
});

export const myReviewsSchema = z.object(pageFields(10, 50));

export const adminReviewsSchema = z.object({
  status: z.enum(['PUBLISHED', 'HIDDEN']).optional(),
  ...pageFields(20, 100),
});

export const reviewParamsSchema = z.object({ id: z.uuid() });

export class CreateReviewBody extends createZodDto(createReviewSchema) {}
export class UpdateReviewBody extends createZodDto(updateReviewSchema) {}
export class ListReviewsQuery extends createZodDto(listReviewsSchema) {}
export class MyReviewsQuery extends createZodDto(myReviewsSchema) {}
export class AdminReviewsQuery extends createZodDto(adminReviewsSchema) {}
export class ReviewParams extends createZodDto(reviewParamsSchema) {}
