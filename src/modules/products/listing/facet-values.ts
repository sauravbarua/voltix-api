import type { AttributeFacet, FacetValue } from '../../catalog/catalog.types';
import { type AttributeType, displayValue } from '../../catalog/spec-format';

export interface AttributeValueCount {
  text: string | null;
  bool: boolean | null;
  count: number;
  swatch_hex?: string | null;
}

/**
 * Value facet of an ENUM, TEXT or BOOLEAN attribute. A selected value that no product
 * matches is kept with a count of 0 so the shopper can still deselect it.
 * Values follow the definition's enum order when it has one, otherwise the label order.
 */
export function buildValueFacets(
  type: AttributeType,
  rows: AttributeValueCount[],
  selected: string[],
  enumOrder: string[] | null,
): FacetValue[] {
  const byValue = new Map<string, FacetValue>();
  for (const row of rows) {
    const value = row.text ?? String(row.bool);
    byValue.set(value, {
      value,
      label: displayValue(type, value),
      count: row.count,
      ...(row.swatch_hex !== undefined ? { swatchHex: row.swatch_hex } : {}),
    });
  }
  for (const value of selected) {
    if (!byValue.has(value))
      byValue.set(value, { value, label: displayValue(type, value), count: 0 });
  }
  const rank = (value: string) => {
    const position = enumOrder?.indexOf(value) ?? -1;
    return position === -1 ? Number.MAX_SAFE_INTEGER : position;
  };
  return [...byValue.values()].sort(
    (a, b) => rank(a.value) - rank(b.value) || a.label.localeCompare(b.label, 'fr'),
  );
}

export function buildRangeFacet(
  base: Omit<AttributeFacet, 'values' | 'range'>,
  row: { min: number | null; max: number | null } | undefined,
): AttributeFacet | null {
  if (!row || row.min === null || row.max === null) return null;
  return { ...base, range: { min: row.min, max: row.max } };
}
