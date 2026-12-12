export interface StockLine {
  variantId: string;
  quantity: number;
}

/**
 * One line per variant, in a fixed order (by variant id). Every caller locks rows in this
 * order, so two orders with the same items in a different order cannot deadlock.
 * Repeated variants are added together.
 */
export function mergeStockLines(lines: StockLine[]): StockLine[] {
  const totals = new Map<string, number>();
  for (const { variantId, quantity } of lines) {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new RangeError(`Invalid quantity ${quantity} for variant ${variantId}`);
    }
    totals.set(variantId, (totals.get(variantId) ?? 0) + quantity);
  }
  return [...totals]
    .map(([variantId, quantity]) => ({ variantId, quantity }))
    .sort((a, b) => (a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0));
}
