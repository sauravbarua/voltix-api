import type { BrandRef, CategoryRef, ImageRef, ProductDetail } from '../catalog/catalog.types';
import {
  type AttributeType,
  type AttributeValueColumns,
  displayValue,
  rawValue,
  withUnit,
} from '../catalog/spec-format';
import { stockStatus } from '../inventory/availability';

const SEO_DESCRIPTION_LENGTH = 160;

export interface DetailProduct {
  id: string;
  slug: string;
  name: string;
  shortDescription: string;
  description: string;
  ratingAverage: number | null;
  ratingCount: number;
  rating1Count: number;
  rating2Count: number;
  rating3Count: number;
  rating4Count: number;
  rating5Count: number;
  updatedAt: Date;
}

export interface DetailVariant {
  id: string;
  sku: string;
  ean: string | null;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockAvailable: number;
}

export interface DetailImage {
  id: string;
  variantId: string | null;
  publicId: string;
  alt: string;
}

export interface SpecRow extends AttributeValueColumns {
  key: string;
  label: string;
  type: AttributeType;
  unit: string | null;
  groupLabel: string;
  position: number;
}

export interface VariantValueRow extends SpecRow {
  variantId: string;
  swatchHex: string | null;
}

export interface DetailInput {
  product: DetailProduct;
  brand: BrandRef & { logo: ImageRef | null };
  breadcrumb: CategoryRef[];
  /** Active variants in display order. Never empty. */
  variants: DetailVariant[];
  /** All images in display order. */
  images: DetailImage[];
  /** Values of PRODUCT-scope attributes. */
  specs: SpecRow[];
  /** Values of VARIANT-scope attributes. */
  variantValues: VariantValueRow[];
}

function buildAxes(rows: VariantValueRow[]): ProductDetail['axes'] {
  const byKey = new Map<string, VariantValueRow[]>();
  for (const row of rows) byKey.set(row.key, [...(byKey.get(row.key) ?? []), row]);

  return [...byKey.values()]
    .sort((a, b) => a[0].position - b[0].position)
    .map((group) => {
      const { key, label, type, unit } = group[0];
      const swatches = new Map<string, string | null>();
      for (const row of group) {
        const raw = rawValue(row);
        if (!swatches.has(raw)) swatches.set(raw, row.swatchHex);
      }
      const raws = [...swatches.keys()];
      if (type === 'NUMBER') raws.sort((a, b) => Number(a) - Number(b));
      return {
        key,
        label,
        type,
        unit,
        values: raws.map((raw) => ({
          value: raw,
          label: withUnit(displayValue(type, raw), unit),
          swatchHex: swatches.get(raw) ?? null,
        })),
      };
    });
}

function buildSpecGroups(specs: SpecRow[]): ProductDetail['specGroups'] {
  const groups = new Map<string, ProductDetail['specGroups'][number]['items']>();
  for (const row of [...specs].sort((a, b) => a.position - b.position)) {
    const items = groups.get(row.groupLabel) ?? [];
    items.push({ label: row.label, value: displayValue(row.type, rawValue(row)), unit: row.unit });
    groups.set(row.groupLabel, items);
  }
  return [...groups].map(([label, items]) => ({ label, items }));
}

export function buildProductDetail(input: DetailInput): ProductDetail {
  const { product, brand, breadcrumb, variants, images, specs, variantValues } = input;

  const variantOrder = new Map(variants.map((variant, position) => [variant.id, position]));
  const orderedValues = [...variantValues].sort(
    (a, b) => (variantOrder.get(a.variantId) ?? 0) - (variantOrder.get(b.variantId) ?? 0),
  );
  const attributesByVariant = new Map<string, Record<string, string>>();
  for (const row of orderedValues) {
    const attributes = attributesByVariant.get(row.variantId) ?? {};
    attributes[row.key] = rawValue(row);
    attributesByVariant.set(row.variantId, attributes);
  }

  const productImageIds = images.filter((image) => image.variantId === null).map((i) => i.id);
  const imageIdsFor = (variantId: string): string[] => {
    const own = images.filter((image) => image.variantId === variantId).map((image) => image.id);
    return own.length > 0 ? own : productImageIds;
  };

  const defaultVariant = variants.find((variant) => variant.stockAvailable > 0) ?? variants[0];

  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand,
    category: breadcrumb[breadcrumb.length - 1],
    breadcrumb,
    shortDescription: product.shortDescription,
    description: product.description,
    images: images.map((image) => ({
      id: image.id,
      publicId: image.publicId,
      alt: image.alt,
      variantIds: image.variantId === null ? [] : [image.variantId],
    })),
    axes: buildAxes(orderedValues),
    variants: variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      ean: variant.ean,
      priceCents: variant.priceCents,
      compareAtPriceCents: variant.compareAtPriceCents,
      ...stockStatus(variant.stockAvailable),
      attributes: attributesByVariant.get(variant.id) ?? {},
      imageIds: imageIdsFor(variant.id),
    })),
    defaultVariantId: defaultVariant.id,
    specGroups: buildSpecGroups(specs),
    rating: {
      average: product.ratingAverage,
      count: product.ratingCount,
      distribution: {
        '1': product.rating1Count,
        '2': product.rating2Count,
        '3': product.rating3Count,
        '4': product.rating4Count,
        '5': product.rating5Count,
      },
    },
    seo: {
      title: `${product.name} | Voltix`,
      description: product.shortDescription.slice(0, SEO_DESCRIPTION_LENGTH),
    },
    updatedAt: product.updatedAt.toISOString(),
  };
}
