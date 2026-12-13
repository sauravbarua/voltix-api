import { frenchPhoneSchema, normalizeFrenchPhone } from './french-phone';

describe('normalizeFrenchPhone', () => {
  it.each([
    ['06 12 34 56 78', '+33612345678'],
    ['06.12.34.56.78', '+33612345678'],
    ['06-12-34-56-78', '+33612345678'],
    ['+33 6 12 34 56 78', '+33612345678'],
    ['0033612345678', '+33612345678'],
    ['01 23 45 67 89', '+33123456789'],
  ])('turns %s into %s', (input, expected) => {
    expect(normalizeFrenchPhone(input)).toBe(expected);
  });

  it.each([
    '',
    '12345',
    '00 12 34 56 78',
    '06 12 34 56 7',
    '06 12 34 56 789',
    '+44 7911 123456',
    '+33 06 12 34 56 78',
    'abcdefghij',
  ])('rejects %j', (input) => {
    expect(normalizeFrenchPhone(input)).toBeNull();
  });
});

describe('frenchPhoneSchema', () => {
  it('returns the normalized number, or a readable error', () => {
    expect(frenchPhoneSchema.parse('06 12 34 56 78')).toBe('+33612345678');
    const result = frenchPhoneSchema.safeParse('nope');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe('Must be a French phone number');
  });
});
