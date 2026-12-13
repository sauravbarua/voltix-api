import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { MAX_LINE_QUANTITY } from './cart.constants';

export const quantitySchema = z.number().int().min(1).max(MAX_LINE_QUANTITY);

// The price is never part of the request: it is read from the database.
export const addCartItemBodySchema = z.object({
  variantId: z.uuid(),
  quantity: quantitySchema.default(1),
});

export class AddCartItemBody extends createZodDto(addCartItemBodySchema) {}
