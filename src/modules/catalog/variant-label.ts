import {
  type AttributeType,
  type AttributeValueColumns,
  displayValue,
  rawValue,
  withUnit,
} from './spec-format';

export interface VariantValueForLabel extends AttributeValueColumns {
  variantId: string;
  type: AttributeType;
  unit: string | null;
  position: number;
}

const SEPARATOR = ' · ';

/**
 * "256 Go · Noir": the variant's attribute values in the order of the attribute definitions.
 * A variant without attributes (a product with a single variant) gets an empty label.
 */
export function variantLabels(values: VariantValueForLabel[]): Map<string, string> {
  const byVariant = new Map<string, VariantValueForLabel[]>();
  for (const value of values) {
    byVariant.set(value.variantId, [...(byVariant.get(value.variantId) ?? []), value]);
  }
  return new Map(
    [...byVariant].map(([variantId, rows]) => [
      variantId,
      [...rows]
        .sort((a, b) => a.position - b.position)
        .map((row) => withUnit(displayValue(row.type, rawValue(row)), row.unit))
        .join(SEPARATOR),
    ]),
  );
}
