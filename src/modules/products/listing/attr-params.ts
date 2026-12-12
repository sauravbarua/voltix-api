import { AppError } from '../../../common/errors/app-error';

export interface AttrParam {
  key: string;
  values?: string[];
  min?: number;
  max?: number;
}

const FLAT_KEY = /^attr\[([^\]]+)\](?:\[(min|max)\])?$/;

function splitList(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : [raw];
  return parts
    .flatMap((part) => (typeof part === 'string' ? part.split(',') : []))
    .map((part) => part.trim())
    .filter(Boolean);
}

function toNumber(key: string, bound: string, raw: unknown): number {
  const text = Array.isArray(raw) ? String(raw[0]) : typeof raw === 'string' ? raw : '';
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid attribute filter', [
      { path: `attr[${key}][${bound}]`, message: 'Expected a number' },
    ]);
  }
  return value;
}

/**
 * Reads `attr[key]=a,b` and `attr[key][min|max]=n` from the raw query.
 * Express 5 keeps these as flat keys; the nested form is accepted too, so the
 * result does not depend on the query parser setting.
 */
export function parseAttrParams(raw: Record<string, unknown>): AttrParam[] {
  const byKey = new Map<string, AttrParam>();
  const entry = (key: string): AttrParam => {
    const existing = byKey.get(key) ?? { key };
    byKey.set(key, existing);
    return existing;
  };
  const assign = (key: string, bound: 'min' | 'max' | undefined, value: unknown): void => {
    const target = entry(key);
    if (bound) target[bound] = toNumber(key, bound, value);
    else {
      const values = splitList(value);
      if (values.length > 0) target.values = values;
    }
  };

  for (const [name, value] of Object.entries(raw)) {
    const flat = FLAT_KEY.exec(name);
    if (flat) {
      assign(flat[1], flat[2] as 'min' | 'max' | undefined, value);
    } else if (
      name === 'attr' &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      for (const [key, inner] of Object.entries(value)) {
        if (inner !== null && typeof inner === 'object' && !Array.isArray(inner)) {
          const bounds = inner as { min?: unknown; max?: unknown };
          if (bounds.min !== undefined) assign(key, 'min', bounds.min);
          if (bounds.max !== undefined) assign(key, 'max', bounds.max);
        } else {
          assign(key, undefined, inner);
        }
      }
    }
  }
  return [...byKey.values()].filter(
    (param) => param.values !== undefined || param.min !== undefined || param.max !== undefined,
  );
}
