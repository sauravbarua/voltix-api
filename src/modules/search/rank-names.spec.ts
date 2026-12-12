import { rankByName } from './rank-names';

const brands = [{ name: 'Samsung' }, { name: 'Asus' }, { name: 'Apple' }, { name: 'LG' }];

describe('rankByName', () => {
  it('ignores case and accents and puts prefix matches first', () => {
    expect(rankByName(brands, 'S', 3).map((item) => item.name)).toEqual(['Samsung', 'Asus']);
    expect(
      rankByName([{ name: 'Écrans PC' }, { name: 'Téléviseurs et écrans' }], 'ecran', 5),
    ).toEqual([{ name: 'Écrans PC' }, { name: 'Téléviseurs et écrans' }]);
  });

  it('respects the limit and an empty query', () => {
    expect(rankByName(brands, 'a', 2)).toHaveLength(2);
    expect(rankByName(brands, ' ', 2)).toEqual([]);
  });
});
