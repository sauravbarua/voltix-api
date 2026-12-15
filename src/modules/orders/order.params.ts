import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const orderParamsSchema = z.object({ id: z.uuid() });

export class OrderParams extends createZodDto(orderParamsSchema) {}
