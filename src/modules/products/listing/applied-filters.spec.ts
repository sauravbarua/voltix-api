import { buildAppliedFilters, formatPrice } from './applied-filters';

describe('formatPrice', () => {
  it('shows whole euros without decimals', () => {
    expect(formatPrice(50000)).toBe('500 €');
    expect(formatPrice(129990)).toBe('1 299,90 €');
  });
});

describe('buildAppliedFilters', () => {
  it('builds one chip per active filter with the key the URL uses', () => {
    const chips = buildAppliedFilters({
      brands: [{ slug: 'apple', name: 'Apple' }],
      filters: {
        categoryIds: [],
        inStock: true,
        minPriceCents: 50000,
        attrs: [
          {
            key: 'storage',
            label: 'Stockage',
            type: 'NUMBER',
            unit: 'Go',
            productDefinitionIds: [],
            variantDefinitionIds: ['d'],
            min: 256,
          },
          {
            key: 'color',
            label: 'Couleur',
            type: 'ENUM',
            unit: null,
            productDefinitionIds: [],
            variantDefinitionIds: ['d'],
            values: ['Noir'],
          },
        ],
      },
    });

    expect(chips).toEqual([
      { key: 'brand', label: 'Apple', value: 'apple' },
      { key: 'minPrice', label: 'À partir de 500 €', value: '50000' },
      { key: 'inStock', label: 'En stock', value: 'true' },
      { key: 'attr[storage][min]', label: 'Stockage ≥ 256 Go', value: '256' },
      { key: 'attr[color]', label: 'Couleur : Noir', value: 'Noir' },
    ]);
  });

  it('has no chips without filters', () => {
    expect(buildAppliedFilters({ brands: [], filters: { categoryIds: [], attrs: [] } })).toEqual(
      [],
    );
  });
});
