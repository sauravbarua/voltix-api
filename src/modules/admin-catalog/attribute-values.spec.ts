import { canonical, checkVariantSet, type DefinitionRow, toValueRows } from './attribute-values';

const definitions: DefinitionRow[] = [
  { id: 'd-screen', key: 'screen_size', type: 'NUMBER', scope: 'PRODUCT', enumValues: null },
  { id: 'd-5g', key: 'has_5g', type: 'BOOLEAN', scope: 'PRODUCT', enumValues: null },
  { id: 'd-ram', key: 'ram_gb', type: 'NUMBER', scope: 'VARIANT', enumValues: null },
  { id: 'd-color', key: 'color', type: 'ENUM', scope: 'VARIANT', enumValues: ['Noir', 'Blanc'] },
  { id: 'd-os', key: 'os', type: 'TEXT', scope: 'PRODUCT', enumValues: null },
];

describe('toValueRows', () => {
  it('stores each value in the column of its type', () => {
    expect(
      toValueRows(definitions, 'PRODUCT', { screen_size: 6.1, has_5g: false, os: 'Android' }),
    ).toEqual([
      { attributeDefinitionId: 'd-screen', valueNumber: 6.1, valueText: null, valueBoolean: null },
      { attributeDefinitionId: 'd-5g', valueNumber: null, valueText: null, valueBoolean: false },
      {
        attributeDefinitionId: 'd-os',
        valueNumber: null,
        valueText: 'Android',
        valueBoolean: null,
      },
    ]);
  });

  it('keeps an ENUM value in the text column', () => {
    expect(toValueRows(definitions, 'VARIANT', { color: 'Noir' })[0]).toMatchObject({
      valueText: 'Noir',
    });
  });

  it.each([
    ['an unknown key', 'PRODUCT', { nope: 1 }, 'not a spec'],
    ['a variant axis given as a spec', 'PRODUCT', { ram_gb: 8 }, 'not a spec'],
    ['a spec given as an axis', 'VARIANT', { screen_size: 6 }, 'not a variant axis'],
    ['a number given as text', 'PRODUCT', { screen_size: '6.1' }, 'must be a number'],
    ['a text given as a boolean', 'PRODUCT', { has_5g: 'yes' }, 'true or false'],
    ['a number given in a text field', 'PRODUCT', { os: 12 }, 'must be a text'],
    ['an ENUM value out of the list', 'VARIANT', { color: 'Rouge' }, 'one of: Noir, Blanc'],
  ] as const)('refuses %s', (_name, scope, input, message) => {
    expect(() => toValueRows(definitions, scope, input)).toThrow(message);
  });
});

describe('checkVariantSet', () => {
  const axes = ['ram_gb', 'color'];

  it('lets a single variant have no axis at all', () => {
    expect(() => checkVariantSet(axes, [{ ref: 'A', values: {} }])).not.toThrow();
  });

  it('accepts variants with distinct, complete combinations', () => {
    expect(() =>
      checkVariantSet(axes, [
        { ref: 'A', values: { ram_gb: '8', color: 'Noir' } },
        { ref: 'B', values: { ram_gb: '8', color: 'Blanc' } },
        { ref: 'C', values: { ram_gb: '16', color: 'Noir' } },
      ]),
    ).not.toThrow();
  });

  it('refuses a variant that misses an axis once there are several', () => {
    expect(() =>
      checkVariantSet(axes, [
        { ref: 'A', values: { ram_gb: '8', color: 'Noir' } },
        { ref: 'B', values: { ram_gb: '8' } },
      ]),
    ).toThrow('Variant B needs a value for: color');
  });

  it('refuses two variants with the same combination', () => {
    expect(() =>
      checkVariantSet(axes, [
        { ref: 'A', values: { ram_gb: '8', color: 'Noir' } },
        { ref: 'B', values: { ram_gb: '8', color: 'Noir' } },
      ]),
    ).toThrow('Variants A and B have the same combination');
  });

  it('compares numbers in their canonical form', () => {
    expect(canonical(8)).toBe('8');
    expect(canonical(true)).toBe('true');
    expect(canonical('Noir')).toBe('Noir');
  });
});
