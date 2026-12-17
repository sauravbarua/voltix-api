import { shouldSeedCatalog } from './seed-options';

const ARGV = ['node', 'seed.js'];

describe('shouldSeedCatalog', () => {
  it('seeds the catalog outside production', () => {
    expect(shouldSeedCatalog('development', ARGV)).toBe(true);
    expect(shouldSeedCatalog('test', ARGV)).toBe(true);
  });

  it('skips the catalog in production by default', () => {
    expect(shouldSeedCatalog('production', ARGV)).toBe(false);
  });

  it('seeds the catalog in production when asked', () => {
    expect(shouldSeedCatalog('production', [...ARGV, '--with-catalog'])).toBe(true);
  });

  it('does not accept a look-alike argument', () => {
    expect(shouldSeedCatalog('production', [...ARGV, '--with-catalog-now'])).toBe(false);
  });
});
