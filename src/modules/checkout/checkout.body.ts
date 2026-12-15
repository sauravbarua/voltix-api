import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

// No price, total or shipping value is accepted: the server reads them from the database.
export const checkoutBodySchema = z.object({ shippingAddressId: z.uuid() });

export class CheckoutBody extends createZodDto(checkoutBodySchema) {}
