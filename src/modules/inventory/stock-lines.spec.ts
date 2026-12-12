import { mergeStockLines } from './stock-lines';

describe('mergeStockLines', () => {
  it('sorts by variant id, whatever the input order', () => {
    const forwards = mergeStockLines([
      { variantId: 'a', quantity: 1 },
      { variantId: 'b', quantity: 2 },
    ]);
    const backwards = mergeStockLines([
      { variantId: 'b', quantity: 2 },
      { variantId: 'a', quantity: 1 },
    ]);

    expect(forwards).toEqual(backwards);
    expect(forwards.map((line) => line.variantId)).toEqual(['a', 'b']);
  });

  it('adds up repeated variants', () => {
    expect(
      mergeStockLines([
        { variantId: 'a', quantity: 1 },
        { variantId: 'a', quantity: 2 },
      ]),
    ).toEqual([{ variantId: 'a', quantity: 3 }]);
  });

  it('rejects a quantity that is not a positive whole number', () => {
    for (const quantity of [0, -1, 1.5, Number.NaN]) {
      expect(() => mergeStockLines([{ variantId: 'a', quantity }])).toThrow(RangeError);
    }
  });
});
