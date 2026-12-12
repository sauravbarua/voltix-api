import { pgTable, text } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns';

export const brands = pgTable('brands', {
  id,
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  logoPublicId: text('logo_public_id'),
  ...timestamps,
});
