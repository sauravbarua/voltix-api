import {
  resolveAttrFilters,
  buildConditions,
  type FilterDefinition,
  Params,
} from './listing-filters';

const definitions: FilterDefinition[] = [
  { id: 'd-color', key: 'color', label: 'Couleur', type: 'ENUM', unit: null, scope: 'VARIANT' },
  {
    id: 'd-storage',
    key: 'storage',
    label: 'Stockage',
    type: 'NUMBER',
    unit: 'Go',
    scope: 'VARIANT',
  },
  { id: 'd-5g', key: 'has_5g', label: '5G', type: 'BOOLEAN', unit: null, scope: 'PRODUCT' },
  { id: 'd-color-2', key: 'color', label: 'Couleur', type: 'ENUM', unit: null, scope: 'VARIANT' },
];

describe('resolveAttrFilters', () => {
  it('matches a key to every definition that carries it', () => {
    const [color] = resolveAttrFilters([{ key: 'color', values: ['Noir'] }], definitions);

    expect(color).toMatchObject({
      variantDefinitionIds: ['d-color', 'd-color-2'],
      productDefinitionIds: [],
      values: ['Noir'],
    });
  });

  it('ignores a key no definition has', () => {
    expect(resolveAttrFilters([{ key: 'nope', values: ['x'] }], definitions)).toEqual([]);
  });

  it('rejects a bound on a text attribute and a plain value on a numeric one', () => {
    expect(() => resolveAttrFilters([{ key: 'color', min: 1 }], definitions)).toThrow();
    expect(() => resolveAttrFilters([{ key: 'storage', values: ['256'] }], definitions)).toThrow();
    expect(() => resolveAttrFilters([{ key: 'has_5g', values: ['maybe'] }], definitions)).toThrow();
  });
});

describe('buildConditions', () => {
  const [color, storage] = resolveAttrFilters(
    [
      { key: 'color', values: ['Noir'] },
      { key: 'storage', min: 256 },
    ],
    definitions,
  );
  const filters = {
    categoryIds: ['c1'],
    brandIds: ['b1'],
    minPriceCents: 1000,
    inStock: true,
    onSale: true,
    minRating: 4,
    attrs: [color, storage],
  };

  it('always limits to active products in the listed categories', () => {
    const conditions = buildConditions({ categoryIds: ['c1'], attrs: [] }, new Params());

    expect(conditions).toHaveLength(2);
    expect(conditions[0]).toBe(`p.status = 'ACTIVE'`);
  });

  it('adds one condition per filter and binds every value as a parameter', () => {
    const params = new Params();
    const conditions = buildConditions(filters, params);

    expect(conditions).toHaveLength(2 + 1 + 1 + 1 + 1 + 1 + 2);
    expect(conditions.join(' ')).not.toContain('Noir');
    expect(params.values).toContainEqual(['Noir']);
    expect(params.values).toContain(256);
  });

  it.each([
    ['brand', 1],
    ['price', 1],
    ['stock', 1],
    ['rating', 1],
    ['attr:color', 1],
    ['attr:storage', 1],
  ] as const)('leaves out the %s filter for its own facet', (dimension, removed) => {
    const all = buildConditions(filters, new Params()).length;
    const without = buildConditions(filters, new Params(), dimension).length;

    expect(all - without).toBe(removed);
  });
});
