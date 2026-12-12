import type { BuiltQuery } from '../../../database/raw-query';
import { buildConditions, type ListingFilters, Params } from './listing-filters';
import { relevanceRank } from './search-sql';

export type ListingSortKey = 'newest' | 'price_asc' | 'price_desc' | 'rating_desc' | 'relevance';

// id is the stable tie-break of every order; each order matches an index from Phase 2.
const ORDER: Record<Exclude<ListingSortKey, 'relevance'>, string> = {
  newest: 'p.published_at desc nulls last, p.id asc',
  price_asc: 'p.min_price_cents asc, p.id asc',
  price_desc: 'p.min_price_cents desc, p.id desc',
  rating_desc: 'p.rating_average desc nulls last, p.id asc',
};

const where = (conditions: string[]) => conditions.join('\n  and ');

export function buildIdsQuery(
  filters: ListingFilters,
  sort: ListingSortKey,
  page: number,
  pageSize: number,
): BuiltQuery {
  const params = new Params();
  const conditions = buildConditions(filters, params);
  let order: string;
  if (sort === 'relevance') {
    if (!filters.q) throw new Error('relevance sort needs a search text');
    order = `${relevanceRank(params.add(filters.q))} desc, p.id asc`;
  } else {
    order = ORDER[sort];
  }
  const limit = params.add(pageSize);
  const offset = params.add((page - 1) * pageSize);
  return {
    text: `select p.id from products p\nwhere ${where(conditions)}\norder by ${order}\nlimit ${limit} offset ${offset}`,
    params: params.values,
  };
}

export function buildCountQuery(filters: ListingFilters): BuiltQuery {
  const params = new Params();
  const conditions = buildConditions(filters, params);
  return {
    text: `select count(*)::int as total from products p\nwhere ${where(conditions)}`,
    params: params.values,
  };
}

export function buildBrandFacetQuery(filters: ListingFilters): BuiltQuery {
  const params = new Params();
  const conditions = buildConditions(filters, params, 'brand');
  return {
    text: `select b.id, b.slug, b.name, count(*)::int as count\nfrom products p join brands b on b.id = p.brand_id\nwhere ${where(conditions)}\ngroup by b.id, b.slug, b.name`,
    params: params.values,
  };
}

export function buildPriceFacetQuery(filters: ListingFilters): BuiltQuery {
  const params = new Params();
  const conditions = buildConditions(filters, params, 'price');
  return {
    text: `select min(pf.price_cents)::int as min, max(pf.price_cents)::int as max\nfrom products p join product_variants pf on pf.product_id = p.id and pf.is_active\nwhere ${where(conditions)}`,
    params: params.values,
  };
}

export function buildStockFacetQuery(filters: ListingFilters): BuiltQuery {
  const params = new Params();
  const conditions = buildConditions(filters, params, 'stock');
  conditions.push(
    'exists (select 1 from product_variants sf where sf.product_id = p.id and sf.is_active and sf.stock_available > 0)',
  );
  return {
    text: `select count(*)::int as count from products p\nwhere ${where(conditions)}`,
    params: params.values,
  };
}

export const RATING_STEPS = [4, 3, 2, 1] as const;

export function buildRatingFacetQuery(filters: ListingFilters): BuiltQuery {
  const params = new Params();
  const conditions = buildConditions(filters, params, 'rating');
  const columns = RATING_STEPS.map(
    (step) => `count(*) filter (where p.rating_average >= ${step})::int as r${step}`,
  );
  return {
    text: `select ${columns.join(', ')} from products p\nwhere ${where(conditions)}`,
    params: params.values,
  };
}

export interface AttributeFacetTarget {
  key: string;
  definitionId: string;
  scope: 'PRODUCT' | 'VARIANT';
  numeric: boolean;
}

/**
 * Value counts (or the numeric range) of one attribute over the products that match
 * every filter except the filter on this attribute.
 */
export function buildAttributeFacetQuery(
  filters: ListingFilters,
  target: AttributeFacetTarget,
): BuiltQuery {
  const params = new Params();
  const conditions = buildConditions(filters, params, `attr:${target.key}`);
  const definition = params.add(target.definitionId);
  const isProduct = target.scope === 'PRODUCT';
  const from = isProduct
    ? 'from product_attribute_values av join products p on p.id = av.product_id'
    : 'from variant_attribute_values av join product_variants af on af.id = av.variant_id and af.is_active join products p on p.id = af.product_id';
  const select = target.numeric
    ? 'select min(av.value_number) as min, max(av.value_number) as max'
    : `select av.value_text as text, av.value_boolean as bool, count(distinct p.id)::int as count${isProduct ? '' : ', max(av.swatch_hex) as swatch_hex'}`;
  const group = target.numeric ? '' : '\ngroup by av.value_text, av.value_boolean';
  return {
    text: `${select}\n${from}\nwhere av.attribute_definition_id = ${definition}::uuid\n  and ${where(conditions)}${group}`,
    params: params.values,
  };
}
