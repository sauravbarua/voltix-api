import type { Availability } from '../inventory/availability';
import type { AttributeType } from './spec-format';

export type { Availability };

export type Money = number;
export interface ImageRef {
  publicId: string;
  alt: string;
}
export interface BrandRef {
  id: string;
  name: string;
  slug: string;
}
export interface CategoryRef {
  id: string;
  name: string;
  slug: string;
}
export interface KeySpec {
  label: string;
  value: string;
}

export interface ProductCard {
  id: string;
  slug: string;
  name: string;
  brand: BrandRef;
  image: ImageRef | null;
  priceFromCents: Money;
  compareAtFromCents: Money | null;
  hasMultiplePrices: boolean;
  rating: { average: number | null; count: number };
  availability: Availability;
  lowStockQuantity: number | null;
  keySpecs: KeySpec[];
  badges: ('SALE' | 'NEW')[];
}

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  brand: BrandRef & { logo: ImageRef | null };
  category: CategoryRef;
  breadcrumb: CategoryRef[];
  shortDescription: string;
  description: string;
  images: (ImageRef & { id: string; variantIds: string[] })[];
  axes: {
    key: string;
    label: string;
    type: AttributeType;
    unit: string | null;
    values: { value: string; label: string; swatchHex: string | null }[];
  }[];
  variants: {
    id: string;
    sku: string;
    ean: string | null;
    priceCents: Money;
    compareAtPriceCents: Money | null;
    availability: Availability;
    lowStockQuantity: number | null;
    attributes: Record<string, string>;
    imageIds: string[];
  }[];
  defaultVariantId: string;
  specGroups: { label: string; items: { label: string; value: string; unit: string | null }[] }[];
  rating: {
    average: number | null;
    count: number;
    distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  };
  seo: { title: string; description: string };
  updatedAt: string;
}

export interface CategoryTreeNode {
  id: string;
  name: string;
  slug: string;
  image: ImageRef | null;
  productCount: number;
  children: CategoryTreeNode[];
}

export interface CategoryDetail extends CategoryRef {
  description: string | null;
  image: ImageRef | null;
  breadcrumb: CategoryRef[];
  children: (CategoryRef & { productCount: number })[];
}

export interface BrandSummary extends BrandRef {
  description: string | null;
  logo: ImageRef | null;
  productCount: number;
}

export interface FacetValue {
  value: string;
  label: string;
  count: number;
  swatchHex?: string | null;
}

export interface AttributeFacet {
  key: string;
  label: string;
  type: AttributeType;
  unit: string | null;
  scope: 'PRODUCT' | 'VARIANT';
  values?: FacetValue[];
  range?: { min: number; max: number };
}

export interface ListingFacets {
  brands: FacetValue[];
  price: { min: Money; max: Money };
  inStockCount: number;
  ratings: { min: number; count: number }[];
  attributes: AttributeFacet[];
}

export interface AppliedFilter {
  key: string;
  label: string;
  value: string;
}

export interface ProductListing {
  items: ProductCard[];
  page: number;
  pageSize: number;
  total: number;
  category: CategoryDetail | null;
  facets: ListingFacets;
  appliedFilters: AppliedFilter[];
}

export interface SuggestionsResponse {
  products: {
    id: string;
    slug: string;
    name: string;
    brand: BrandRef;
    image: ImageRef | null;
    priceFromCents: Money;
  }[];
  categories: CategoryRef[];
  brands: BrandRef[];
}

export interface CompareRow {
  key: string;
  label: string;
  groupLabel: string;
  unit: string | null;
  /** One entry per compared product, in the order of the request; null when the product has no value. */
  values: (string | null)[];
  allEqual: boolean;
}

export interface CompareResponse {
  category: CategoryRef;
  products: ProductCard[];
  rows: CompareRow[];
}

export interface HomeResponse {
  categories: Omit<CategoryTreeNode, 'children'>[];
  deals: ProductCard[];
  newArrivals: ProductCard[];
  topBrands: BrandSummary[];
}

export interface SitemapEntry {
  slug: string;
  updatedAt: string;
}

export interface SitemapResponse {
  products: SitemapEntry[];
  categories: SitemapEntry[];
  brands: SitemapEntry[];
}
