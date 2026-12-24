BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE qke_search_verse_documents (
 import_batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
 source_record_key text NOT NULL, surah_number smallint NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
 ayah_number smallint NOT NULL CHECK (ayah_number > 0), text_original text NOT NULL,
 text_search text NOT NULL, normalized_text text NOT NULL, indexed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(import_batch_id,source_record_key),
 FOREIGN KEY(import_batch_id,source_record_key) REFERENCES qke_staging_verse_records(import_batch_id,source_record_key) ON DELETE CASCADE
);
CREATE INDEX idx_qke_search_verse_location ON qke_search_verse_documents(surah_number,ayah_number);
CREATE INDEX idx_qke_search_verse_original_trgm ON qke_search_verse_documents USING gin(text_original gin_trgm_ops);
CREATE INDEX idx_qke_search_verse_normalized_trgm ON qke_search_verse_documents USING gin(normalized_text gin_trgm_ops);
CREATE TABLE qke_search_word_documents (
 import_batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
 source_record_key text NOT NULL, surah_number smallint NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
 ayah_number smallint NOT NULL CHECK (ayah_number > 0), word_position integer NOT NULL CHECK (word_position > 0),
 text_original text NOT NULL, normalized_text text NOT NULL, indexed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(import_batch_id,source_record_key),
 FOREIGN KEY(import_batch_id,source_record_key) REFERENCES qke_staging_word_records(import_batch_id,source_record_key) ON DELETE CASCADE
);
CREATE INDEX idx_qke_search_word_normalized_trgm ON qke_search_word_documents USING gin(normalized_text gin_trgm_ops);
CREATE INDEX idx_qke_search_word_location ON qke_search_word_documents(surah_number,ayah_number,word_position);
CREATE TABLE qke_pattern_collections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE,
 title_ar text NOT NULL, title_en text, description text,
 collection_kind text NOT NULL CHECK(collection_kind IN ('verse_opening','verse_ending','surah_ending','opening_and_ending','similarity','manual')),
 matching_strategy text NOT NULL CHECK(matching_strategy IN ('prefix','suffix','prefix_and_suffix','similarity','manual')),
 pattern_original text, pattern_normalized text, token_count smallint CHECK(token_count IS NULL OR token_count>0),
 generation_method text NOT NULL DEFAULT 'manual', generation_version text,
 review_status text NOT NULL DEFAULT 'draft' CHECK(review_status IN ('draft','under_review','approved','published','rejected','retired')),
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE qke_pattern_collection_verses (
 collection_id uuid NOT NULL REFERENCES qke_pattern_collections(id) ON DELETE CASCADE,
 import_batch_id uuid NOT NULL, source_record_key text NOT NULL,
 surah_number smallint NOT NULL, ayah_number smallint NOT NULL, match_excerpt text,
 match_metadata jsonb NOT NULL DEFAULT '{}'::jsonb, position integer NOT NULL CHECK(position>0),
 PRIMARY KEY(collection_id,import_batch_id,source_record_key), UNIQUE(collection_id,position),
 FOREIGN KEY(import_batch_id,source_record_key) REFERENCES qke_search_verse_documents(import_batch_id,source_record_key) ON DELETE CASCADE
);
CREATE INDEX idx_qke_collection_verses_location ON qke_pattern_collection_verses(surah_number,ayah_number);
CREATE OR REPLACE VIEW qke_reviewed_root_occurrences AS
 SELECT r.id AS root_id,r.root_text,wa.id AS analysis_id,wo.id AS word_occurrence_id,
 wo.source_text AS word_text,wo.position AS word_position,s.surah_number,s.ayah_number,
 wa.part_of_speech,wa.features,wa.source_claim_id,wa.review_status
 FROM word_analyses wa JOIN roots r ON r.id=wa.root_id
 JOIN quran_word_occurrences wo ON wo.id=wa.word_occurrence_id
 JOIN qke_staging_word_records s ON s.source_record_key=wo.source_record_key AND s.import_batch_id=wo.import_batch_id
 WHERE wa.review_status='reviewed';
INSERT INTO qke_schema_migrations(version) VALUES('004_search_collections') ON CONFLICT DO NOTHING;
COMMIT;
