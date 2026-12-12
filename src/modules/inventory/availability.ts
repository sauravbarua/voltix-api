export type Availability = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export const LOW_STOCK_THRESHOLD = 5;

export interface StockStatus {
  availability: Availability;
  lowStockQuantity: number | null;
}

export function stockStatus(stockAvailable: number): StockStatus {
  if (stockAvailable <= 0) return { availability: 'OUT_OF_STOCK', lowStockQuantity: null };
  if (stockAvailable <= LOW_STOCK_THRESHOLD) {
    return { availability: 'LOW_STOCK', lowStockQuantity: stockAvailable };
  }
  return { availability: 'IN_STOCK', lowStockQuantity: null };
}

/** The status is monotonic in stock, so the best variant is the one with the most stock. */
export function bestStockStatus(stocks: number[]): StockStatus {
  return stockStatus(Math.max(0, ...stocks));
}
