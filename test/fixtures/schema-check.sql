\set ON_ERROR_STOP on

SELECT (SELECT count(*) FROM brands) AS brands,
       (SELECT count(*) FROM categories) AS categories,
       (SELECT count(*) FROM attribute_definitions) AS attributes,
       (SELECT count(*) FROM products) AS products,
       (SELECT count(*) FROM product_variants) AS variants,
       (SELECT count(*) FROM stock_movements) AS movements;

SELECT count(*) AS stock_mismatches
FROM product_variants v
WHERE v.stock_available <>
      coalesce((SELECT sum(m.delta) FROM stock_movements m WHERE m.variant_id = v.id), 0);

SELECT public.immutable_unaccent('Téléviseur écran') AS unaccented;

SELECT indexname FROM pg_indexes
WHERE indexname IN ('orders_user_pending_uq', 'addresses_one_default_uq',
                    'products_search_fts_idx', 'products_name_trgm_idx', 'brands_name_trgm_idx')
ORDER BY indexname;

-- Constraint checks; everything is rolled back.
BEGIN;

INSERT INTO users (email, password_hash, first_name, last_name, terms_accepted_at)
VALUES ('schema-check@example.test', 'x', 'Test', 'Test', now());

INSERT INTO orders (number, user_id, subtotal_cents, shipping_cents, total_cents,
                    vat_included_cents, email, shipping_address, idempotency_key, expires_at)
SELECT 'CHECK-1', id, 100, 0, 100, 17, email, '{}', 'a', now()
FROM users WHERE email = 'schema-check@example.test';

DO $$
BEGIN
  INSERT INTO orders (number, user_id, subtotal_cents, shipping_cents, total_cents,
                      vat_included_cents, email, shipping_address, idempotency_key, expires_at)
  SELECT 'CHECK-2', id, 100, 0, 100, 17, email, '{}', 'b', now()
  FROM users WHERE email = 'schema-check@example.test';
  RAISE EXCEPTION 'FAIL: a second pending order was accepted';
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'OK: one pending order per user';
END $$;

DO $$
BEGIN
  UPDATE product_variants SET stock_available = -1;
  RAISE EXCEPTION 'FAIL: negative stock was accepted';
EXCEPTION WHEN check_violation THEN
  RAISE NOTICE 'OK: stock cannot be negative';
END $$;

ROLLBACK;