import type { BrandRef, ImageRef, KeySpec, ProductCard } from '../catalog/catalog.types';
import { type AttributeType, displayValue, withUnit } from '../catalog/spec-format';
import { bestStockStatus } from '../inventory/availability';

export const NEW_PRODUCT_DAYS = 30;
const MAX_KEY_SPECS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CardProduct {
  id: string;
  slug: string;
  name: string;
  minPriceCents: number;
  ratingAverage: number | null;
  ratingCount: number;
  publishedAt: Date | null;
}

export interface CardVariant {
  priceCents: number;
  compareAtPriceCents: number | null;
  stockAvailable: number;
}

/** One stored value of a highlighted attribute (a variant-scope attribute has one per variant). */
export interface HighlightValue {
  definitionId: string;
  position: number;
  label: string;
  type: AttributeType;
  unit: string | null;
  raw: string;
}

export interface CardInput {
  product: CardProduct;
  brand: BrandRef;
  image: ImageRef | null;
  variants: CardVariant[];
  highlights: HighlightValue[];
}

export function buildKeySpecs(highlights: HighlightValue[]): KeySpec[] {
  const groups = new Map<string, HighlightValue[]>();
  for (const highlight of highlights) {
    groups.set(highlight.definitionId, [...(groups.get(highlight.definitionId) ?? []), highlight]);
  }
  return [...groups.values()]
    .sort((a, b) => a[0].position - b[0].position)
    .slice(0, MAX_KEY_SPECS)
    .map((group) => {
      const { label, type, unit } = group[0];
      const raws = [...new Set(group.map((item) => item.raw))];
      if (type === 'NUMBER') raws.sort((a, b) => Number(a) - Number(b));
      const value = raws.map((raw) => displayValue(type, raw)).join(' / ');
      return { label, value: withUnit(value, unit) };
    });
}

export function buildProductCard(input: CardInput, now: Date): ProductCard {
  const { product, brand, image, variants, highlights } = input;
  const cheapest = variants.reduce<CardVariant | undefined>(
    (best, variant) => (!best || variant.priceCents < best.priceCents ? variant : best),
    undefined,
  );
  const compareAtFromCents = cheapest?.compareAtPriceCents ?? null;
  const stock = bestStockStatus(variants.map((variant) => variant.stockAvailable));
  const isNew =
    product.publishedAt !== null &&
    now.getTime() - product.publishedAt.getTime() <= NEW_PRODUCT_DAYS * DAY_MS;

  const badges: ProductCard['badges'] = [];
  if (compareAtFromCents !== null) badges.push('SALE');
  if (isNew) badges.push('NEW');

  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand,
    image,
    priceFromCents: cheapest?.priceCents ?? product.minPriceCents,
    compareAtFromCents,
    hasMultiplePrices: new Set(variants.map((variant) => variant.priceCents)).size > 1,
    rating: { average: product.ratingAverage, count: product.ratingCount },
    availability: stock.availability,
    lowStockQuantity: stock.lowStockQuantity,
    keySpecs: buildKeySpecs(highlights),
    badges,
  };
}
