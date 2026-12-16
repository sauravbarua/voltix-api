import { type AttributeType, type AttributeValueColumns, rawValue } from '../catalog/spec-format';
import { invalid } from './or-conflict';

export type AttributeInput = string | number | boolean;

export interface DefinitionRow {
  id: string;
  key: string;
  type: AttributeType;
  scope: 'PRODUCT' | 'VARIANT';
  enumValues: string[] | null;
}

export interface ValueRow extends AttributeValueColumns {
  attributeDefinitionId: string;
}

const NONE = {
  valueNumber: null,
  valueText: null,
  valueBoolean: null,
} satisfies AttributeValueColumns;

function toColumns(definition: DefinitionRow, value: AttributeInput): AttributeValueColumns {
  const { key, type } = definition;
  switch (type) {
    case 'NUMBER':
      if (typeof value !== 'number') throw invalid(`${key} must be a number`);
      return { ...NONE, valueNumber: value };
    case 'BOOLEAN':
      if (typeof value !== 'boolean') throw invalid(`${key} must be true or false`);
      return { ...NONE, valueBoolean: value };
    case 'TEXT':
      if (typeof value !== 'string') throw invalid(`${key} must be a text`);
      return { ...NONE, valueText: value };
    case 'ENUM':
      if (typeof value !== 'string' || !definition.enumValues?.includes(value)) {
        throw invalid(`${key} must be one of: ${(definition.enumValues ?? []).join(', ')}`);
      }
      return { ...NONE, valueText: value };
  }
}

/** The values of one scope, checked against the category's definitions: known key, right type. */
export function toValueRows(
  definitions: DefinitionRow[],
  scope: DefinitionRow['scope'],
  input: Record<string, AttributeInput>,
): ValueRow[] {
  const byKey = new Map(
    definitions.filter((definition) => definition.scope === scope).map((d) => [d.key, d]),
  );
  return Object.entries(input).map(([key, value]) => {
    const definition = byKey.get(key);
    if (!definition) {
      throw invalid(
        `${key} is not a ${scope === 'PRODUCT' ? 'spec' : 'variant axis'} of this category`,
      );
    }
    return { attributeDefinitionId: definition.id, ...toColumns(definition, value) };
  });
}

export interface VariantValues {
  /** How the variant is named in an error: its SKU. */
  ref: string;
  /** Axis key to canonical value (the string form the API uses everywhere). */
  values: Record<string, string>;
}

export const canonical = (value: AttributeInput): string =>
  rawValue({
    valueNumber: typeof value === 'number' ? value : null,
    valueBoolean: typeof value === 'boolean' ? value : null,
    valueText: typeof value === 'string' ? value : null,
  });

/**
 * With several variants, the shopper tells them apart by the axes of the category: every variant
 * has a value for every axis, and no two variants share the same combination. A single variant
 * may have any, or none.
 */
export function checkVariantSet(axisKeys: string[], variants: VariantValues[]): void {
  if (variants.length < 2) return;
  for (const variant of variants) {
    const missing = axisKeys.filter((key) => variant.values[key] === undefined);
    if (missing.length > 0)
      throw invalid(`Variant ${variant.ref} needs a value for: ${missing.join(', ')}`);
  }
  const seen = new Map<string, string>();
  for (const variant of variants) {
    const combination = JSON.stringify(axisKeys.map((key) => variant.values[key]));
    const twin = seen.get(combination);
    if (twin)
      throw invalid(`Variants ${twin} and ${variant.ref} have the same combination of axes`);
    seen.set(combination, variant.ref);
  }
}
