BEGIN;
CREATE TABLE qke_staging_verse_records (
 import_batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
 source_record_key text NOT NULL, source_record_id bigint, surah_number smallint, ayah_number smallint,
 source_text text, source_payload jsonb NOT NULL,
 PRIMARY KEY (import_batch_id, source_record_key)
);
CREATE TABLE qke_staging_word_records (
 import_batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
 source_record_key text NOT NULL, source_record_id bigint, surah_number smallint, ayah_number smallint,
 word_position integer, source_text text, source_payload jsonb NOT NULL,
 PRIMARY KEY (import_batch_id, source_record_key)
);
CREATE INDEX idx_staging_verse_location ON qke_staging_verse_records(import_batch_id, surah_number, ayah_number);
CREATE INDEX idx_staging_word_location ON qke_staging_word_records(import_batch_id, surah_number, ayah_number, word_position);
INSERT INTO qke_schema_migrations(version) VALUES ('002_raw_staging') ON CONFLICT DO NOTHING;
COMMIT;
