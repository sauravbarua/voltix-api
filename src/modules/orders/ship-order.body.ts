import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

// Free text: there is no carrier integration. Both are optional, but a blank string is not a value.
export const shipOrderBodySchema = z.object({
  carrier: z.string().trim().min(1).max(60).optional(),
  trackingNumber: z.string().trim().min(1).max(100).optional(),
});

export class ShipOrderBody extends createZodDto(shipOrderBodySchema) {}
