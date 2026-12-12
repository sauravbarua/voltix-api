import type { AppliedFilter } from '../../catalog/catalog.types';
import { displayValue, withUnit } from '../../catalog/spec-format';
import type { ListingFilters } from './listing-filters';

const money = (fractionDigits: number) =>
  new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
const wholeEuros = money(0);
const euroCents = money(2);

/** "500 €" or "1 299,90 €"; the space is a plain one so labels compare predictably. */
export function formatPrice(cents: number): string {
  const formatter = cents % 100 === 0 ? wholeEuros : euroCents;
  return formatter.format(cents / 100).replace(/\s/g, ' ');
}

export interface AppliedFilterInput {
  filters: ListingFilters;
  brands: { slug: string; name: string }[];
}

/** One chip per active filter, in a stable order; `key` and `value` are what the URL carries. */
export function buildAppliedFilters({ filters, brands }: AppliedFilterInput): AppliedFilter[] {
  const applied: AppliedFilter[] = [];
  if (filters.q) applied.push({ key: 'q', label: `Recherche : ${filters.q}`, value: filters.q });
  for (const brand of brands) applied.push({ key: 'brand', label: brand.name, value: brand.slug });
  if (filters.minPriceCents !== undefined) {
    applied.push({
      key: 'minPrice',
      label: `À partir de ${formatPrice(filters.minPriceCents)}`,
      value: String(filters.minPriceCents),
    });
  }
  if (filters.maxPriceCents !== undefined) {
    applied.push({
      key: 'maxPrice',
      label: `Jusqu'à ${formatPrice(filters.maxPriceCents)}`,
      value: String(filters.maxPriceCents),
    });
  }
  if (filters.inStock) applied.push({ key: 'inStock', label: 'En stock', value: 'true' });
  if (filters.minRating !== undefined) {
    applied.push({
      key: 'minRating',
      label: `${filters.minRating} étoiles et plus`,
      value: String(filters.minRating),
    });
  }
  if (filters.onSale) applied.push({ key: 'onSale', label: 'En promotion', value: 'true' });
  for (const attr of filters.attrs) {
    for (const value of attr.values ?? []) {
      applied.push({
        key: `attr[${attr.key}]`,
        label: `${attr.label} : ${displayValue(attr.type, value)}`,
        value,
      });
    }
    for (const bound of ['min', 'max'] as const) {
      const value = attr[bound];
      if (value === undefined) continue;
      const text = withUnit(displayValue('NUMBER', String(value)), attr.unit);
      applied.push({
        key: `attr[${attr.key}][${bound}]`,
        label: `${attr.label} ${bound === 'min' ? '≥' : '≤'} ${text}`,
        value: String(value),
      });
    }
  }
  return applied;
}
