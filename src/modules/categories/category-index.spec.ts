import { CategoryIndex, type CategoryRow } from './category-index';

const row = (
  slug: string,
  parentId: string | null,
  overrides: Partial<CategoryRow> = {},
): CategoryRow => ({
  id: slug,
  parentId,
  name: slug,
  slug,
  description: null,
  imagePublicId: null,
  position: 0,
  isActive: true,
  updatedAt: new Date(0),
  ...overrides,
});

const index = new CategoryIndex([
  row('audio', null),
  row('casques', 'audio'),
  row('enceintes', 'audio', { isActive: false }),
  row('portables', 'enceintes'),
  row('gaming', null, { isActive: false }),
  row('consoles', 'gaming'),
]);

describe('CategoryIndex', () => {
  it('hides inactive categories and everything below them', () => {
    expect(index.isVisible('casques')).toBe(true);
    expect(index.isVisible('enceintes')).toBe(false);
    expect(index.isVisible('portables')).toBe(false);
    expect(index.isVisible('consoles')).toBe(false);
    expect(index.findVisible('consoles')).toBeUndefined();
  });

  it('lists the visible roots and children', () => {
    expect(index.visibleRoots().map((item) => item.slug)).toEqual(['audio']);
    expect(index.visibleChildren('audio').map((item) => item.slug)).toEqual(['casques']);
  });

  it('includes only visible descendants in a subtree', () => {
    expect(index.subtreeIds('audio').sort()).toEqual(['audio', 'casques']);
  });

  it('builds the breadcrumb from the root down to the category', () => {
    expect(index.breadcrumb('casques').map((item) => item.slug)).toEqual(['audio', 'casques']);
  });

  it('orders siblings by position, then name', () => {
    const sorted = new CategoryIndex([
      row('root', null),
      row('b', 'root', { position: 1 }),
      row('c', 'root', { position: 0 }),
      row('a', 'root', { position: 1 }),
    ]);

    expect(sorted.visibleChildren('root').map((item) => item.slug)).toEqual(['c', 'a', 'b']);
  });
});
