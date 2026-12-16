import { checkParent, depthOf } from './category-tree';

//  a ── b ── c        d
const nodes = [
  { id: 'a', parentId: null },
  { id: 'b', parentId: 'a' },
  { id: 'c', parentId: 'b' },
  { id: 'd', parentId: null },
];

describe('category tree rules', () => {
  it('counts levels from 1', () => {
    expect(depthOf(nodes, 'a')).toBe(1);
    expect(depthOf(nodes, 'c')).toBe(3);
  });

  it('accepts a top-level category and a child of a shallow parent', () => {
    expect(() => checkParent(nodes, undefined, null)).not.toThrow();
    expect(() => checkParent(nodes, undefined, 'b')).not.toThrow();
    expect(() => checkParent(nodes, 'd', 'a')).not.toThrow();
  });

  it('refuses a fourth level', () => {
    expect(() => checkParent(nodes, undefined, 'c')).toThrow('3 levels');
  });

  it('counts the subtree that moves with the category', () => {
    // d under c would make d level 4; a (with b and c below) under d would make c level 4.
    expect(() => checkParent(nodes, 'd', 'c')).toThrow('3 levels');
    expect(() => checkParent(nodes, 'a', 'd')).toThrow('3 levels');
  });

  it('refuses a category inside itself or inside its own subtree', () => {
    expect(() => checkParent(nodes, 'a', 'a')).toThrow('inside itself');
    expect(() => checkParent(nodes, 'a', 'c')).toThrow('inside itself');
  });

  it('refuses an unknown parent', () => {
    expect(() => checkParent(nodes, undefined, 'zzz')).toThrow('does not exist');
  });
});
