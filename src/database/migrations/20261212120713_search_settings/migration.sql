-- pg_trgm's word_similarity_threshold defaults to 0.6, which rejects a one-letter typo in a
-- short word ("ipone" scores 0.44 against "iPhone"). 0.4 accepts typos and still rejects
-- unrelated words. It applies to new connections of this database.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET pg_trgm.word_similarity_threshold = 0.4', current_database());
END
$$;
