import { slugify } from './slugify';

describe('slugify', () => {
  it('removes accents and punctuation', () => {
    expect(slugify('Téléviseurs et écrans (55")')).toBe('televiseurs-et-ecrans-55');
  });

  it('keeps the plus sign meaningful', () => {
    expect(slugify('Galaxy S25+')).toBe('galaxy-s25-plus');
  });
});
