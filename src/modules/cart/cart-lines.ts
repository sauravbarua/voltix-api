import type { ImageRef } from '../catalog/catalog.types';
import { toImageRef } from '../catalog/image-ref';
import { stockStatus } from '../inventory/availability';
import { computeTotals, type ShippingRules } from './cart-totals';
import type { Cart, CartLine } from './cart.types';

export interface CartLineRow {
  id: string;
  quantity: number;
  priceAtAddCents: number;
  variantId: string;
  sku: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockAvailable: number;
  productId: string;
  productName: string;
  productSlug: string;
  /** The variant is active, the product is ACTIVE and its category is visible. */
  sellable: boolean;
}

export interface LineImageRow {
  productId: string;
  variantId: string | null;
  publicId: string;
  alt: string;
}

/**
 * The picture of a line: the first image of its variant, else the first image of the product.
 * `images` must already be in display order.
 */
function lineImage(row: CartLineRow, images: LineImageRow[]): ImageRef | null {
  const ofProduct = images.filter((image) => image.productId === row.productId);
  const chosen =
    ofProduct.find((image) => image.variantId === row.variantId) ??
    ofProduct.find((image) => image.variantId === null);
  return chosen ? toImageRef(chosen.publicId, chosen.alt) : null;
}

function buildLine(row: CartLineRow, images: LineImageRow[], label: string): CartLine {
  const stock = stockStatus(row.stockAvailable);
  const exceedsStock = row.quantity > row.stockAvailable;
  const issue = !row.sellable ? 'UNAVAILABLE' : exceedsStock ? 'QUANTITY_EXCEEDS_STOCK' : null;
  return {
    id: row.id,
    variantId: row.variantId,
    productId: row.productId,
    productName: row.productName,
    productSlug: row.productSlug,
    variantLabel: label,
    sku: row.sku,
    image: lineImage(row, images),
    // Always the current price: price_at_add only decides the notice.
    unitPriceCents: row.priceCents,
    compareAtPriceCents: row.compareAtPriceCents,
    priceChanged: row.priceCents !== row.priceAtAddCents,
    quantity: row.quantity,
    lineTotalCents: row.priceCents * row.quantity,
    availability: row.sellable ? stock.availability : 'OUT_OF_STOCK',
    // Shown when the stock limits the customer: it is low, or it is below what they asked for.
    availableQuantity:
      row.sellable && (issue === 'QUANTITY_EXCEEDS_STOCK' || stock.availability === 'LOW_STOCK')
        ? row.stockAvailable
        : null,
    issue,
  };
}

export interface CartInput {
  id: string;
  /** In display order. */
  rows: CartLineRow[];
  images: LineImageRow[];
  labels: Map<string, string>;
  shipping: ShippingRules;
}

/** Lines that cannot be bought are listed but left out of the totals. */
export function buildCart({ id, rows, images, labels, shipping }: CartInput): Cart {
  const lines = rows.map((row) => buildLine(row, images, labels.get(row.variantId) ?? ''));
  const subtotalCents = lines
    .filter((line) => line.issue !== 'UNAVAILABLE')
    .reduce((sum, line) => sum + line.lineTotalCents, 0);
  return {
    id,
    lines,
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    totals: computeTotals(subtotalCents, shipping),
  };
}
