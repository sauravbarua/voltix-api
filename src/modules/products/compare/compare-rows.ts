import type { CompareRow } from '../../catalog/catalog.types';
import { type AttributeType, displayValue, withUnit } from '../../catalog/spec-format';

export const MAX_COMPARE = 3;

export interface CompareDefinition {
  id: string;
  key: string;
  label: string;
  type: AttributeType;
  unit: string | null;
  groupLabel: string;
}

/** One stored value, as its canonical string. A variant attribute has one per variant. */
export interface CompareValue {
  productId: string;
  definitionId: string;
  raw: string;
}

/**
 * Rows aligned by product, in the order of `productIds` and of `definitions`.
 * A product with several values (one per variant) shows them joined, like `256 / 512 Go`.
 * A row where no product has a value is left out.
 */
export function buildCompareRows(
  definitions: CompareDefinition[],
  productIds: string[],
  values: CompareValue[],
): CompareRow[] {
  const rows: CompareRow[] = [];
  for (const definition of definitions) {
    const cells = productIds.map((productId) => {
      const raws = [
        ...new Set(
          values
            .filter(
              (value) => value.productId === productId && value.definitionId === definition.id,
            )
            .map((value) => value.raw),
        ),
      ];
      if (raws.length === 0) return null;
      if (definition.type === 'NUMBER') raws.sort((a, b) => Number(a) - Number(b));
      return withUnit(
        raws.map((raw) => displayValue(definition.type, raw)).join(' / '),
        definition.unit,
      );
    });
    if (cells.every((cell) => cell === null)) continue;
    rows.push({
      key: definition.key,
      label: definition.label,
      groupLabel: definition.groupLabel,
      unit: definition.unit,
      values: cells,
      allEqual: cells.every((cell) => cell === cells[0]),
    });
  }
  return rows;
}
