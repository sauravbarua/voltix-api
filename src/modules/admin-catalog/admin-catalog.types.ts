import type { ImageRef } from '../catalog/catalog.types';

export type AttributeValue = string | number | boolean;

export interface AdminBrand {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo: ImageRef | null;
}

export interface AdminCategory {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  image: ImageRef | null;
  position: number;
  isActive: boolean;
}

export interface AdminAttribute {
  id: string;
  categoryId: string;
  key: string;
  label: string;
  type: 'NUMBER' | 'TEXT' | 'BOOLEAN' | 'ENUM';
  scope: 'PRODUCT' | 'VARIANT';
  groupLabel: string;
  unit: string | null;
  isFilterable: boolean;
  isComparable: boolean;
  isHighlight: boolean;
  position: number;
  enumValues: string[] | null;
}

export interface AdminImage extends ImageRef {
  id: string;
  position: number;
  variantId: string | null;
}

export interface AdminVariant {
  id: string;
  sku: string;
  ean: string | null;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockAvailable: number;
  isActive: boolean;
  position: number;
  attributes: Record<string, AttributeValue>;
  swatches: Record<string, string>;
}

export interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  brand: { id: string; name: string; slug: string };
  category: { id: string; name: string; slug: string };
  shortDescription: string;
  description: string;
  specs: Record<string, AttributeValue>;
  variants: AdminVariant[];
  images: AdminImage[];
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProductSummary {
  id: string;
  slug: string;
  name: string;
  status: AdminProduct['status'];
  brand: { id: string; name: string };
  category: { id: string; name: string };
  minPriceCents: number;
  variantCount: number;
  updatedAt: string;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface StockMovement {
  id: string;
  delta: number;
  type: 'RECEIPT' | 'ADJUSTMENT' | 'RESERVE' | 'RELEASE';
  reason: string | null;
  orderId: string | null;
  actorUserId: string | null;
  createdAt: string;
}

export interface InventoryRow {
  variantId: string;
  sku: string;
  productId: string;
  productName: string;
  stockAvailable: number;
  isActive: boolean;
}
