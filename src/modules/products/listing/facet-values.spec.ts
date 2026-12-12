import { buildRangeFacet, buildValueFacets } from './facet-values';

describe('buildValueFacets', () => {
  const rows = [
    { text: 'Noir', bool: null, count: 3, swatch_hex: '#1c1c1e' },
    { text: 'Argent', bool: null, count: 2, swatch_hex: '#d1d3d4' },
  ];

  it('follows the enum order of the definition and carries swatches', () => {
    const values = buildValueFacets('ENUM', rows, [], ['Noir', 'Argent']);

    expect(values.map((value) => value.value)).toEqual(['Noir', 'Argent']);
    expect(values[0]).toEqual({ value: 'Noir', label: 'Noir', count: 3, swatchHex: '#1c1c1e' });
  });

  it('keeps a selected value that no product matches, with a count of 0', () => {
    const values = buildValueFacets('ENUM', rows, ['Vert'], null);

    expect(values.find((value) => value.value === 'Vert')).toEqual({
      value: 'Vert',
      label: 'Vert',
      count: 0,
    });
  });

  it('labels booleans in French', () => {
    const values = buildValueFacets('BOOLEAN', [{ text: null, bool: true, count: 4 }], [], null);

    expect(values).toEqual([{ value: 'true', label: 'Oui', count: 4 }]);
  });
});

describe('buildRangeFacet', () => {
  const base = {
    key: 'storage',
    label: 'Stockage',
    type: 'NUMBER' as const,
    unit: 'Go',
    scope: 'VARIANT' as const,
  };

  it('returns the range, or nothing when no product has a value', () => {
    expect(buildRangeFacet(base, { min: 128, max: 512 })?.range).toEqual({ min: 128, max: 512 });
    expect(buildRangeFacet(base, { min: null, max: null })).toBeNull();
    expect(buildRangeFacet(base, undefined)).toBeNull();
  });
});
