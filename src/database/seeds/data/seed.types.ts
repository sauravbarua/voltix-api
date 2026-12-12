export type SpecValue = string | number | boolean;

export interface SeedVariant {
  priceCents: number;
  stock: number;
  options: Record<string, string | number>;
  compareAtCents?: number;
}

export interface SeedProduct {
  brand: string;
  category: string;
  name: string;
  summary: string;
  specs: Record<string, SpecValue>;
  variants: SeedVariant[];
}

export interface SeedAttribute {
  key: string;
  label: string;
  type: 'NUMBER' | 'TEXT' | 'BOOLEAN' | 'ENUM';
  scope: 'PRODUCT' | 'VARIANT';
  group: string;
  unit?: string;
  values?: string[];
  highlight?: boolean;
}

export interface SeedCategory {
  name: string;
  slug: string;
  children: { name: string; slug: string }[];
}

export const variant = (
  priceCents: number,
  stock: number,
  options: SeedVariant['options'] = {},
  compareAtCents?: number,
): SeedVariant => ({ priceCents, stock, options, compareAtCents });

export const product = (
  brand: string,
  category: string,
  name: string,
  summary: string,
  specs: SeedProduct['specs'],
  variants: SeedVariant[],
): SeedProduct => ({ brand, category, name, summary, specs, variants });
