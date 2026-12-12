import { compareQuerySchema } from './compare.query';

describe('compareQuerySchema', () => {
  it('splits and de-duplicates the slugs', () => {
    expect(compareQuerySchema.parse({ slugs: 'a, b,a' }).slugs).toEqual(['a', 'b']);
  });

  it('needs two to three different products', () => {
    expect(compareQuerySchema.safeParse({ slugs: 'a' }).success).toBe(false);
    expect(compareQuerySchema.safeParse({ slugs: 'a,a' }).success).toBe(false);
    expect(compareQuerySchema.safeParse({ slugs: 'a,b,c,d' }).success).toBe(false);
    expect(compareQuerySchema.safeParse({}).success).toBe(false);
    expect(compareQuerySchema.safeParse({ slugs: 'a,b,c' }).success).toBe(true);
  });
});
