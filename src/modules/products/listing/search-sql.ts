// These expressions repeat the ones in the search_indexes migration on purpose:
// Postgres only uses an expression index when the query spells the expression the same way.
const UNACCENT = 'public.immutable_unaccent';
const SEARCH_VECTOR = (alias: string) =>
  `to_tsvector('french'::regconfig, ${UNACCENT}(${alias}.search_text))`;
const SEARCH_QUERY = (q: string) => `websearch_to_tsquery('french'::regconfig, ${UNACCENT}(${q}))`;

/**
 * Ids of the products that match a search, from three indexed sources:
 * French full-text, trigram similarity on the name (typos) and an exact SKU or EAN.
 * `q` is the placeholder of the search text.
 */
export function matchedProductIds(q: string): string {
  return [
    `select s.id from products s where ${SEARCH_VECTOR('s')} @@ ${SEARCH_QUERY(q)}`,
    `select s.id from products s where ${UNACCENT}(${q}) <% ${UNACCENT}(s.name)`,
    `select sv.product_id from product_variants sv where sv.sku = upper(${q})`,
    `select sv.product_id from product_variants sv where sv.ean = ${q}`,
  ].join(' union ');
}

/** Higher is better: an exact SKU or EAN first, then name similarity, then full-text rank. */
export function relevanceRank(q: string): string {
  return [
    `(case when exists (select 1 from product_variants rv where rv.product_id = p.id and (rv.sku = upper(${q}) or rv.ean = ${q})) then 100 else 0 end)`,
    `word_similarity(${UNACCENT}(${q}), ${UNACCENT}(p.name))`,
    `ts_rank(${SEARCH_VECTOR('p')}, ${SEARCH_QUERY(q)})`,
  ].join(' + ');
}
