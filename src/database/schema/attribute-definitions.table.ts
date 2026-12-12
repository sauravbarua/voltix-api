import { boolean, integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { categories } from './categories.table';
import { id, timestamps } from './columns';
import { attributeScope, attributeType } from './enums';

export const attributeDefinitions = pgTable(
  'attribute_definitions',
  {
    id,
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    label: text('label').notNull(),
    type: attributeType('type').notNull(),
    unit: text('unit'),
    scope: attributeScope('scope').notNull(),
    groupLabel: text('group_label').notNull(),
    isFilterable: boolean('is_filterable').notNull().default(false),
    isComparable: boolean('is_comparable').notNull().default(false),
    isHighlight: boolean('is_highlight').notNull().default(false),
    position: integer('position').notNull().default(0),
    enumValues: text('enum_values').array(),
    ...timestamps,
  },
  (t) => [unique('attribute_definitions_category_key_uq').on(t.categoryId, t.key)],
);
