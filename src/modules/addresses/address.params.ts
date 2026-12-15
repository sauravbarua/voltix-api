import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const addressParamsSchema = z.object({ id: z.uuid() });

export class AddressParams extends createZodDto(addressParamsSchema) {}
