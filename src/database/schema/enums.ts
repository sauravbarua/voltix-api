import { pgEnum } from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', ['CUSTOMER', 'ADMIN']);
export const attributeType = pgEnum('attribute_type', ['NUMBER', 'TEXT', 'BOOLEAN', 'ENUM']);
export const attributeScope = pgEnum('attribute_scope', ['PRODUCT', 'VARIANT']);
export const productStatus = pgEnum('product_status', ['DRAFT', 'ACTIVE', 'ARCHIVED']);
export const stockMovementType = pgEnum('stock_movement_type', [
  'RECEIPT',
  'ADJUSTMENT',
  'RESERVE',
  'RELEASE',
]);
export const orderStatus = pgEnum('order_status', [
  'PENDING_PAYMENT',
  'PAID',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'EXPIRED',
]);
export const reviewStatus = pgEnum('review_status', ['PUBLISHED', 'HIDDEN']);
