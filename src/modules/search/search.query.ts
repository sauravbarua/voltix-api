import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const MIN_SUGGESTION_LENGTH = 2;

export const suggestionsQuerySchema = z.object({
  q: z.string().trim().min(MIN_SUGGESTION_LENGTH).max(100),
});

export class SuggestionsQuery extends createZodDto(suggestionsQuerySchema) {}
