import { suggestionsQuerySchema } from './search.query';

describe('suggestionsQuerySchema', () => {
  it('needs at least two characters after trimming', () => {
    expect(suggestionsQuerySchema.safeParse({ q: 'i' }).success).toBe(false);
    expect(suggestionsQuerySchema.safeParse({ q: ' i ' }).success).toBe(false);
    expect(suggestionsQuerySchema.parse({ q: ' ip ' }).q).toBe('ip');
    expect(suggestionsQuerySchema.safeParse({}).success).toBe(false);
  });
});
