import { parseAttrParams } from './attr-params';

describe('parseAttrParams', () => {
  it('reads the flat keys that Express 5 produces', () => {
    expect(
      parseAttrParams({
        'attr[color]': 'Noir,Bleu',
        'attr[storage][min]': '256',
        'attr[storage][max]': '512',
        page: '2',
      }),
    ).toEqual([
      { key: 'color', values: ['Noir', 'Bleu'] },
      { key: 'storage', min: 256, max: 512 },
    ]);
  });

  it('reads the nested shape of the extended query parser', () => {
    expect(
      parseAttrParams({ attr: { color: 'Noir', storage: { min: '128' }, has_5g: 'true' } }),
    ).toEqual([
      { key: 'color', values: ['Noir'] },
      { key: 'storage', min: 128 },
      { key: 'has_5g', values: ['true'] },
    ]);
  });

  it('ignores empty values and unrelated keys', () => {
    expect(parseAttrParams({ 'attr[color]': ' , ', brand: 'apple', 'attrition[x]': '1' })).toEqual(
      [],
    );
  });

  it('rejects a bound that is not a number', () => {
    expect(() => parseAttrParams({ 'attr[storage][min]': 'abc' })).toThrow(
      'Invalid attribute filter',
    );
  });
});
