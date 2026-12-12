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
import { productVariants } from './product-variants.table';

export const variantAttributeValues = pgTable(
  'variant_attribute_values',
  {
    variantId: uuid('variant_id')
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    attributeDefinitionId: uuid('attribute_definition_id')
      .notNull()
      .references(() => attributeDefinitions.id, { onDelete: 'cascade' }),
    valueNumber: doublePrecision('value_number'),
    valueText: text('value_text'),
    valueBoolean: boolean('value_boolean'),
    swatchHex: text('swatch_hex'),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.variantId, t.attributeDefinitionId] }),
    index('variant_attribute_values_definition_idx').on(t.attributeDefinitionId),
    check(
      'variant_attribute_values_one_value',
      sql`num_nonnulls(${t.valueNumber}, ${t.valueText}, ${t.valueBoolean}) = 1`,
    ),
  ],
);
