import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import {
  attributeDefinitions,
  categories,
  productAttributeValues,
  variantAttributeValues,
} from '../../database/schema';
import type { AdminAttribute } from './admin-catalog.types';
import type { CreateAttributeBody, UpdateAttributeBody } from './attribute.body';
import { conflict, invalid, orConflict } from './or-conflict';

const toAttribute = (row: typeof attributeDefinitions.$inferSelect): AdminAttribute => ({
  id: row.id,
  categoryId: row.categoryId,
  key: row.key,
  label: row.label,
  type: row.type,
  scope: row.scope,
  groupLabel: row.groupLabel,
  unit: row.unit,
  isFilterable: row.isFilterable,
  isComparable: row.isComparable,
  isHighlight: row.isHighlight,
  position: row.position,
  enumValues: row.enumValues,
});

const notFound = () => AppError.notFound('Attribute not found');

/** The spec and variant-axis definitions of a category. Products belong to leaf categories, so do definitions. */
@Injectable()
export class AttributesAdminService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async list(categoryId: string): Promise<AdminAttribute[]> {
    await this.requireCategory(categoryId);
    const rows = await this.db
      .select()
      .from(attributeDefinitions)
      .where(eq(attributeDefinitions.categoryId, categoryId))
      .orderBy(
        asc(attributeDefinitions.scope),
        asc(attributeDefinitions.position),
        asc(attributeDefinitions.key),
      );
    return rows.map(toAttribute);
  }

  async create(categoryId: string, input: CreateAttributeBody): Promise<AdminAttribute> {
    await this.requireCategory(categoryId);
    const [child] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.parentId, categoryId))
      .limit(1);
    if (child)
      throw conflict('Attributes belong to leaf categories: this category has subcategories');
    const [created] = await orConflict('This category already has an attribute with this key', () =>
      this.db
        .insert(attributeDefinitions)
        .values({
          categoryId,
          key: input.key,
          label: input.label,
          type: input.type,
          scope: input.scope,
          groupLabel: input.groupLabel,
          unit: input.unit ?? null,
          isFilterable: input.isFilterable,
          isComparable: input.isComparable,
          isHighlight: input.isHighlight,
          position: input.position,
          enumValues: input.enumValues ?? null,
        })
        .returning(),
    );
    return toAttribute(created);
  }

  async update(id: string, input: UpdateAttributeBody): Promise<AdminAttribute> {
    const [current] = await this.db
      .select()
      .from(attributeDefinitions)
      .where(eq(attributeDefinitions.id, id));
    if (!current) throw notFound();
    if (input.enumValues !== undefined) await this.checkEnumValues(current, input.enumValues);
    const [updated] = await this.db
      .update(attributeDefinitions)
      .set({
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.groupLabel !== undefined ? { groupLabel: input.groupLabel } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.isFilterable !== undefined ? { isFilterable: input.isFilterable } : {}),
        ...(input.isComparable !== undefined ? { isComparable: input.isComparable } : {}),
        ...(input.isHighlight !== undefined ? { isHighlight: input.isHighlight } : {}),
        ...(input.position !== undefined ? { position: input.position } : {}),
        ...(input.enumValues !== undefined ? { enumValues: input.enumValues } : {}),
      })
      .where(eq(attributeDefinitions.id, id))
      .returning();
    return toAttribute(updated);
  }

  async remove(id: string): Promise<void> {
    const [current] = await this.db
      .select()
      .from(attributeDefinitions)
      .where(eq(attributeDefinitions.id, id));
    if (!current) throw notFound();
    if ((await this.valueCount(id)) > 0) throw conflict('Products already use this attribute');
    await this.db.delete(attributeDefinitions).where(eq(attributeDefinitions.id, id));
  }

  /** Values can be added to a list at any time, but one that products use cannot be taken away. */
  private async checkEnumValues(
    current: typeof attributeDefinitions.$inferSelect,
    enumValues: string[],
  ): Promise<void> {
    if (current.type !== 'ENUM') throw invalid('Only an ENUM attribute has a list of values');
    if (new Set(enumValues).size !== enumValues.length)
      throw invalid('The values must be different');
    const removed = (current.enumValues ?? []).filter((value) => !enumValues.includes(value));
    if (removed.length === 0) return;
    const [[axis], [spec]] = await Promise.all([
      this.db
        .select({ value: variantAttributeValues.valueText })
        .from(variantAttributeValues)
        .where(
          and(
            eq(variantAttributeValues.attributeDefinitionId, current.id),
            inArray(variantAttributeValues.valueText, removed),
          ),
        )
        .limit(1),
      this.db
        .select({ value: productAttributeValues.valueText })
        .from(productAttributeValues)
        .where(
          and(
            eq(productAttributeValues.attributeDefinitionId, current.id),
            inArray(productAttributeValues.valueText, removed),
          ),
        )
        .limit(1),
    ]);
    const used = axis ?? spec;
    if (used) throw conflict(`The value ${used.value ?? ''} is still used by products`);
  }

  private async valueCount(definitionId: string): Promise<number> {
    const [[spec], [axis]] = await Promise.all([
      this.db
        .select({ n: count() })
        .from(productAttributeValues)
        .where(eq(productAttributeValues.attributeDefinitionId, definitionId)),
      this.db
        .select({ n: count() })
        .from(variantAttributeValues)
        .where(eq(variantAttributeValues.attributeDefinitionId, definitionId)),
    ]);
    return spec.n + axis.n;
  }

  private async requireCategory(categoryId: string): Promise<void> {
    const [found] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, categoryId));
    if (!found) throw AppError.notFound('Category not found');
  }
}
