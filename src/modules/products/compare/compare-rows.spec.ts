import { buildCompareRows, type CompareDefinition } from './compare-rows';

const definition = (id: string, overrides: Partial<CompareDefinition> = {}): CompareDefinition => ({
  id,
  key: id,
  label: id,
  type: 'TEXT',
  unit: null,
  groupLabel: 'Général',
  ...overrides,
});

describe('buildCompareRows', () => {
  const definitions = [
    definition('screen', { type: 'NUMBER', unit: 'pouces' }),
    definition('storage', { type: 'NUMBER', unit: 'Go' }),
    definition('chip'),
    definition('unused'),
  ];
  const values = [
    { productId: 'a', definitionId: 'screen', raw: '6.9' },
    { productId: 'b', definitionId: 'screen', raw: '6.3' },
    { productId: 'a', definitionId: 'storage', raw: '512' },
    { productId: 'a', definitionId: 'storage', raw: '256' },
    { productId: 'b', definitionId: 'storage', raw: '256' },
    { productId: 'b', definitionId: 'storage', raw: '512' },
    { productId: 'a', definitionId: 'chip', raw: 'A19' },
  ];
  const rows = buildCompareRows(definitions, ['a', 'b'], values);

  it('aligns one value per product, in request order', () => {
    expect(rows[0]).toMatchObject({
      key: 'screen',
      values: ['6,9 pouces', '6,3 pouces'],
      allEqual: false,
    });
  });

  it('joins the values of a variant attribute and compares them as sets', () => {
    expect(rows[1]).toMatchObject({
      key: 'storage',
      values: ['256 / 512 Go', '256 / 512 Go'],
      allEqual: true,
    });
  });

  it('leaves a missing value empty and drops rows nobody has', () => {
    expect(rows[2]).toMatchObject({ key: 'chip', values: ['A19', null], allEqual: false });
    expect(rows.map((row) => row.key)).not.toContain('unused');
  });
});
