import { displayValue, rawValue, withUnit } from './spec-format';

describe('spec formatting', () => {
  it('gives every stored value type a canonical string', () => {
    expect(rawValue({ valueNumber: 6.9, valueText: null, valueBoolean: null })).toBe('6.9');
    expect(rawValue({ valueNumber: null, valueText: 'OLED', valueBoolean: null })).toBe('OLED');
    expect(rawValue({ valueNumber: null, valueText: null, valueBoolean: false })).toBe('false');
  });

  it('formats numbers the French way and booleans as Oui or Non', () => {
    expect(displayValue('NUMBER', '6.9')).toBe('6,9');
    expect(displayValue('NUMBER', '55')).toBe('55');
    expect(displayValue('BOOLEAN', 'true')).toBe('Oui');
    expect(displayValue('BOOLEAN', 'false')).toBe('Non');
    expect(displayValue('ENUM', 'OLED')).toBe('OLED');
  });

  it('appends the unit only when there is one', () => {
    expect(withUnit('6,9', 'pouces')).toBe('6,9 pouces');
    expect(withUnit('OLED', null)).toBe('OLED');
  });
});
