import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { orderStatus } from '../../database/schema';
import { listOrdersQuerySchema } from './list-orders.query';

export const adminOrdersQuerySchema = listOrdersQuerySchema.extend({
  status: z.enum(orderStatus.enumValues).optional(),
  /** Matches the order number or the customer's email; an empty box means no search. */
  search: z.string().trim().max(100).optional(),
});

export class AdminOrdersQuery extends createZodDto(adminOrdersQuerySchema) {}
