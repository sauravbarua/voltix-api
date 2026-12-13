import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { quantitySchema } from './add-cart-item.body';

export const updateCartItemBodySchema = z.object({ quantity: quantitySchema });

export class UpdateCartItemBody extends createZodDto(updateCartItemBodySchema) {}
