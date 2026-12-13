import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

// Only needed the first time: a new account cannot be created without accepted terms.
export const googleStartBodySchema = z.object({ acceptsTerms: z.boolean().default(false) });

export class GoogleStartBody extends createZodDto(googleStartBodySchema) {}
