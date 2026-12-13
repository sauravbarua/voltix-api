import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const cartItemParamsSchema = z.object({ id: z.uuid() });

export class CartItemParams extends createZodDto(cartItemParamsSchema) {}
