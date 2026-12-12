import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { slugify } from '../../common/text/slugify';
import { attributeDefinitions, brands, categories } from '../schema';
import { seedAttributes } from './data/attributes';
import { seedBrands } from './data/brands';
import { seedCategories } from './data/categories';

export type SeedTransaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** Brands, categories and attribute definitions. Existing rows are left untouched. */
export async function seedReference(tx: SeedTransaction): Promise<void> {
  await tx
    .insert(brands)
    .values(seedBrands.map((name) => ({ name, slug: slugify(name) })))
    .onConflictDoNothing();

  await tx
    .insert(categories)
    .values(seedCategories.map(({ name, slug }, position) => ({ name, slug, position })))
    .onConflictDoNothing();
  const parents = await tx.select({ id: categories.id, slug: categories.slug }).from(categories);
  const parentIds = new Map(parents.map((row) => [row.slug, row.id]));

  await tx
    .insert(categories)
    .values(
      seedCategories.flatMap((parent) =>
        parent.children.map(({ name, slug }, position) => ({
          name,
          slug,
          position,
          parentId: parentIds.get(parent.slug),
        })),
      ),
    )
    .onConflictDoNothing();
  const rows = await tx.select({ id: categories.id, slug: categories.slug }).from(categories);
  const categoryIds = new Map(rows.map((row) => [row.slug, row.id]));

  await tx
    .insert(attributeDefinitions)
    .values(
      Object.entries(seedAttributes).flatMap(([slug, definitions]) =>
        definitions.map((definition, position) => ({
          categoryId: categoryIds.get(slug)!,
          key: definition.key,
          label: definition.label,
          type: definition.type,
          scope: definition.scope,
          unit: definition.unit,
          groupLabel: definition.group,
          enumValues: definition.values,
          isFilterable: definition.type !== 'TEXT',
          isComparable: true,
          isHighlight: definition.highlight ?? false,
          position,
        })),
      ),
    )
    .onConflictDoNothing();
}
