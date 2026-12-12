import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { attributeDefinitions } from './attribute-definitions.table';
import { timestamps } from './columns';
import { products } from './products.table';

export const productAttributeValues = pgTable(
  'product_attribute_values',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    attributeDefinitionId: uuid('attribute_definition_id')
      .notNull()
      .references(() => attributeDefinitions.id, { onDelete: 'cascade' }),
    valueNumber: doublePrecision('value_number'),
    valueText: text('value_text'),
    valueBoolean: boolean('value_boolean'),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.attributeDefinitionId] }),
    // Spec filters and facets start from the definition, which the primary key does not.
    index('product_attribute_values_definition_idx').on(t.attributeDefinitionId),
    check(
      'product_attribute_values_one_value',
      sql`num_nonnulls(${t.valueNumber}, ${t.valueText}, ${t.valueBoolean}) = 1`,
    ),
  ],
);
