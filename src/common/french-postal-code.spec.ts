import { frenchPostalCodeSchema } from './french-postal-code';

describe('frenchPostalCodeSchema', () => {
  it.each(['75001', '01000', '20000', '20600', '95880', '13001', '  69003 '])(
    'accepts %j',
    (code) => {
      expect(frenchPostalCodeSchema.safeParse(code).success).toBe(true);
    },
  );

  it('trims the value and keeps the leading zero: a postal code is a string', () => {
    expect(frenchPostalCodeSchema.parse(' 01000 ')).toBe('01000');
  });

  it.each([
    '00100',
    '96000',
    '97100',
    '98000',
    '99999',
    '7500',
    '750011',
    '75 001',
    '7500a',
    '',
    'abcde',
  ])('rejects %j', (code) => {
    expect(frenchPostalCodeSchema.safeParse(code).success).toBe(false);
  });
});
