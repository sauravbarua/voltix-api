import { AppError } from '../../../common/errors/app-error';
import type { AttributeType } from '../../catalog/spec-format';
import type { AttrParam } from './attr-params';
import { matchedProductIds } from './search-sql';

export interface FilterDefinition {
  id: string;
  key: string;
  label: string;
  type: AttributeType;
  unit: string | null;
  scope: 'PRODUCT' | 'VARIANT';
}

/** One spec filter, resolved against the attribute definitions of the listed categories. */
export interface AttrFilter {
  key: string;
  label: string;
  type: AttributeType;
  unit: string | null;
  productDefinitionIds: string[];
  variantDefinitionIds: string[];
  values?: string[];
  min?: number;
  max?: number;
}

export interface ListingFilters {
  categoryIds: string[];
  brandIds?: string[];
  q?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  inStock?: boolean;
  minRating?: number;
  onSale?: boolean;
  attrs: AttrFilter[];
}

/** A filter a facet leaves out of its own counts (disjunctive facets). */
export type Dimension = 'brand' | 'price' | 'stock' | 'rating' | `attr:${string}`;

export class Params {
  readonly values: unknown[] = [];

  /** Registers a value and returns its placeholder. */
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

/**
 * Matches spec filters to definitions by key. Unknown keys are ignored (a stale
 * URL must not break the page); a bound on a non-numeric attribute, or a plain
 * value on a numeric one, is a client error.
 */
export function resolveAttrFilters(
  params: AttrParam[],
  definitions: FilterDefinition[],
): AttrFilter[] {
  const resolved: AttrFilter[] = [];
  for (const param of params) {
    const matching = definitions.filter((definition) => definition.key === param.key);
    if (matching.length === 0) continue;
    const { label, type, unit } = matching[0];
    const bad = (message: string) =>
      new AppError('VALIDATION_ERROR', 400, 'Invalid attribute filter', [
        { path: `attr[${param.key}]`, message },
      ]);
    if (type === 'NUMBER' && param.values) throw bad('Use [min] and [max] for a numeric attribute');
    if (type !== 'NUMBER' && (param.min !== undefined || param.max !== undefined)) {
      throw bad('[min] and [max] only apply to a numeric attribute');
    }
    if (
      type === 'BOOLEAN' &&
      param.values?.some((value) => value !== 'true' && value !== 'false')
    ) {
      throw bad('Expected true or false');
    }
    resolved.push({
      key: param.key,
      label,
      type,
      unit,
      productDefinitionIds: matching.filter((d) => d.scope === 'PRODUCT').map((d) => d.id),
      variantDefinitionIds: matching.filter((d) => d.scope === 'VARIANT').map((d) => d.id),
      values: param.values,
      min: param.min,
      max: param.max,
    });
  }
  return resolved;
}

const activeVariant = (alias: string) => `${alias}.product_id = p.id and ${alias}.is_active`;

function valuePredicate(alias: string, attr: AttrFilter, params: Params): string[] {
  if (attr.type === 'NUMBER') {
    const parts: string[] = [];
    if (attr.min !== undefined) parts.push(`${alias}.value_number >= ${params.add(attr.min)}`);
    if (attr.max !== undefined) parts.push(`${alias}.value_number <= ${params.add(attr.max)}`);
    return parts;
  }
  const values = attr.values ?? [];
  if (attr.type === 'BOOLEAN') {
    return [
      `${alias}.value_boolean = any(${params.add(values.map((v) => v === 'true'))}::boolean[])`,
    ];
  }
  return [`${alias}.value_text = any(${params.add(values)}::text[])`];
}

function attrCondition(attr: AttrFilter, params: Params): string {
  const branches: string[] = [];
  if (attr.productDefinitionIds.length > 0) {
    const where = [
      'pv.product_id = p.id',
      `pv.attribute_definition_id = any(${params.add(attr.productDefinitionIds)}::uuid[])`,
      ...valuePredicate('pv', attr, params),
    ];
    branches.push(
      `exists (select 1 from product_attribute_values pv where ${where.join(' and ')})`,
    );
  }
  if (attr.variantDefinitionIds.length > 0) {
    const where = [
      activeVariant('fv'),
      `vv.attribute_definition_id = any(${params.add(attr.variantDefinitionIds)}::uuid[])`,
      ...valuePredicate('vv', attr, params),
    ];
    branches.push(
      `exists (select 1 from variant_attribute_values vv join product_variants fv on fv.id = vv.variant_id where ${where.join(' and ')})`,
    );
  }
  return `(${branches.join(' or ')})`;
}

/**
 * The WHERE conditions of a listing, over `products p`. A variant condition holds
 * when ANY active variant matches. `exclude` leaves one filter out, for the
 * counts of the facet that filter belongs to.
 */
export function buildConditions(
  filters: ListingFilters,
  params: Params,
  exclude?: Dimension,
): string[] {
  const conditions = [
    `p.status = 'ACTIVE'`,
    `p.category_id = any(${params.add(filters.categoryIds)}::uuid[])`,
  ];
  if (filters.q) conditions.push(`p.id in (${matchedProductIds(params.add(filters.q))})`);
  if (filters.brandIds && exclude !== 'brand') {
    conditions.push(`p.brand_id = any(${params.add(filters.brandIds)}::uuid[])`);
  }
  if (exclude !== 'price') {
    const bounds: string[] = [];
    if (filters.minPriceCents !== undefined) {
      bounds.push(`fv.price_cents >= ${params.add(filters.minPriceCents)}`);
    }
    if (filters.maxPriceCents !== undefined) {
      bounds.push(`fv.price_cents <= ${params.add(filters.maxPriceCents)}`);
    }
    if (bounds.length > 0) {
      conditions.push(
        `exists (select 1 from product_variants fv where ${[activeVariant('fv'), ...bounds].join(' and ')})`,
      );
    }
  }
  if (filters.inStock && exclude !== 'stock') {
    conditions.push(
      `exists (select 1 from product_variants fv where ${activeVariant('fv')} and fv.stock_available > 0)`,
    );
  }
  if (filters.minRating !== undefined && exclude !== 'rating') {
    conditions.push(`p.rating_average >= ${params.add(filters.minRating)}`);
  }
  if (filters.onSale) {
    conditions.push(
      `exists (select 1 from product_variants fv where ${activeVariant('fv')} and fv.compare_at_price_cents is not null)`,
    );
  }
  for (const attr of filters.attrs) {
    if (exclude !== `attr:${attr.key}`) conditions.push(attrCondition(attr, params));
  }
  return conditions;
}
