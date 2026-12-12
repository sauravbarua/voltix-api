import { bestStockStatus, LOW_STOCK_THRESHOLD, stockStatus } from './availability';

describe('stockStatus', () => {
  it('is out of stock at zero', () => {
    expect(stockStatus(0)).toEqual({ availability: 'OUT_OF_STOCK', lowStockQuantity: null });
  });

  it('is low from 1 up to the threshold and then reveals the quantity', () => {
    expect(stockStatus(1)).toEqual({ availability: 'LOW_STOCK', lowStockQuantity: 1 });
    expect(stockStatus(LOW_STOCK_THRESHOLD).availability).toBe('LOW_STOCK');
  });

  it('is in stock above the threshold without revealing the quantity', () => {
    expect(stockStatus(LOW_STOCK_THRESHOLD + 1)).toEqual({
      availability: 'IN_STOCK',
      lowStockQuantity: null,
    });
  });
});

describe('bestStockStatus', () => {
  it('uses the variant with the most stock', () => {
    expect(bestStockStatus([0, 3, 2])).toEqual({ availability: 'LOW_STOCK', lowStockQuantity: 3 });
    expect(bestStockStatus([0, 3, 40]).availability).toBe('IN_STOCK');
  });

  it('is out of stock without variants', () => {
    expect(bestStockStatus([]).availability).toBe('OUT_OF_STOCK');
  });
});
