import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const googleCallbackBodySchema = z.object({
  code: z.string().min(1).max(2048),
  state: z.string().min(1).max(256),
});

export class GoogleCallbackBody extends createZodDto(googleCallbackBodySchema) {}
