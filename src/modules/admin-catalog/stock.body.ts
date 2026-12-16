import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageFields } from './fields';

export const stockChangeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('RECEIPT'),
    quantity: z.int().min(1).max(1_000_000),
    reason: z.string().trim().min(1).max(200).optional(),
  }),
  z.object({
    type: z.literal('ADJUSTMENT'),
    delta: z
      .int()
      .min(-1_000_000)
      .max(1_000_000)
      .refine((value) => value !== 0, 'must not be zero'),
    reason: z.string().trim().min(1).max(200),
  }),
]);

export const movementsQuerySchema = z.object(pageFields);

export const inventoryQuerySchema = z.object({
  ...pageFields,
  lowStock: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

/** A union cannot be a DTO class: the controller validates it with a pipe on the parameter. */
export type StockChange = z.infer<typeof stockChangeSchema>;
export class MovementsQuery extends createZodDto(movementsQuerySchema) {}
export class InventoryQuery extends createZodDto(inventoryQuerySchema) {}
