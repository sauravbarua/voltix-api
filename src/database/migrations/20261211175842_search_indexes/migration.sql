CREATE INDEX products_search_fts_idx ON products
USING gin (to_tsvector('french'::regconfig, public.immutable_unaccent(search_text)));
--> statement-breakpoint
CREATE INDEX products_name_trgm_idx ON products
USING gin (public.immutable_unaccent(name) public.gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX brands_name_trgm_idx ON brands
USING gin (public.immutable_unaccent(name) public.gin_trgm_ops);
