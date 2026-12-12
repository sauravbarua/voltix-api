export type AttributeType = 'NUMBER' | 'TEXT' | 'BOOLEAN' | 'ENUM';

export interface AttributeValueColumns {
  valueNumber: number | null;
  valueText: string | null;
  valueBoolean: boolean | null;
}

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/** The canonical string form of a stored value: what the API uses as `value` and as filter input. */
export function rawValue(columns: AttributeValueColumns): string {
  if (columns.valueNumber !== null) return String(columns.valueNumber);
  if (columns.valueBoolean !== null) return String(columns.valueBoolean);
  return columns.valueText ?? '';
}

export function displayValue(type: AttributeType, raw: string): string {
  if (type === 'NUMBER') return numberFormat.format(Number(raw));
  if (type === 'BOOLEAN') return raw === 'true' ? 'Oui' : 'Non';
  return raw;
}

export function withUnit(value: string, unit: string | null): string {
  return unit ? `${value} ${unit}` : value;
}
