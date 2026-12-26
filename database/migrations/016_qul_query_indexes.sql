BEGIN;

CREATE INDEX IF NOT EXISTS idx_qke_qul_verse_lookup
  ON qke_qul_records(dataset_key, record_kind, surah_number, ayah_number)
  WHERE record_kind = 'verse_text';

CREATE INDEX IF NOT EXISTS idx_qke_qul_word_lookup
  ON qke_qul_records(dataset_key, record_kind, surah_number, ayah_number, word_position)
  WHERE record_kind = 'word_text';

INSERT INTO qke_schema_migrations(version)
VALUES ('016_qul_query_indexes')
ON CONFLICT DO NOTHING;

COMMIT;
