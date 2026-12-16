import { authorName } from './author-name';

describe('authorName', () => {
  it.each([
    ['Camille', 'Martin', 'Camille M.'],
    ['Chloé', 'dubois', 'Chloé D.'],
    ['  Léa ', ' Laurent ', 'Léa L.'],
    ['Zoé', 'Élise', 'Zoé É.'],
    ['Ana', '😀Smith', 'Ana 😀.'],
  ])('shows %s %s as %s', (first, last, expected) => {
    expect(authorName(first, last)).toBe(expected);
  });

  it('shows only the first name when there is no last name', () => {
    expect(authorName('Camille', '  ')).toBe('Camille');
  });
});
