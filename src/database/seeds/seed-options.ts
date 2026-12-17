export const WITH_CATALOG_FLAG = '--with-catalog';

/** Production seeds the reference data and the users only, unless the run asks for the catalog too. */
export function shouldSeedCatalog(nodeEnv: string, argv: readonly string[]): boolean {
  return nodeEnv !== 'production' || argv.includes(WITH_CATALOG_FLAG);
}
