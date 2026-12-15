import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const DEFAULT_ORDERS_PAGE_SIZE = 10;
export const MAX_ORDERS_PAGE_SIZE = 50;

export const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_ORDERS_PAGE_SIZE)
    .default(DEFAULT_ORDERS_PAGE_SIZE),
});

export class ListOrdersQuery extends createZodDto(listOrdersQuerySchema) {}
