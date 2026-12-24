BEGIN;
ALTER TABLE qke_search_verse_documents
  ADD COLUMN IF NOT EXISTS normalization_version text NOT NULL DEFAULT 'qke-arabic-search-0.1.0';
ALTER TABLE qke_search_word_documents
  ADD COLUMN IF NOT EXISTS normalization_version text NOT NULL DEFAULT 'qke-arabic-search-0.1.0';
INSERT INTO qke_schema_migrations(version) VALUES ('005_search_projection_version') ON CONFLICT DO NOTHING;
COMMIT;
