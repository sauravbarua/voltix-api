import { variantLabels, type VariantValueForLabel } from './variant-label';

const value = (overrides: Partial<VariantValueForLabel>): VariantValueForLabel => ({
  variantId: 'v1',
  type: 'TEXT',
  unit: null,
  position: 0,
  valueNumber: null,
  valueText: null,
  valueBoolean: null,
  ...overrides,
});

describe('variantLabels', () => {
  it('joins the values in the order of the attribute definitions, with units', () => {
    const labels = variantLabels([
      value({ position: 2, valueText: 'Noir' }),
      value({ position: 1, type: 'NUMBER', unit: 'Go', valueNumber: 256 }),
    ]);

    expect(labels.get('v1')).toBe('256 Go · Noir');
  });

  it('labels each variant on its own', () => {
    const labels = variantLabels([
      value({ variantId: 'a', valueText: 'Rouge' }),
      value({ variantId: 'b', valueText: 'Bleu' }),
    ]);

    expect(labels.get('a')).toBe('Rouge');
    expect(labels.get('b')).toBe('Bleu');
  });

  it('formats booleans in French and gives a variant with no values no label at all', () => {
    const labels = variantLabels([value({ type: 'BOOLEAN', valueBoolean: true })]);

    expect(labels.get('v1')).toBe('Oui');
    expect(labels.has('without-values')).toBe(false);
  });
});
