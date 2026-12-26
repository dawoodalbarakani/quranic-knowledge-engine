BEGIN;

CREATE TABLE IF NOT EXISTS qke_qul_datasets (
  dataset_key text PRIMARY KEY,
  resource_path text NOT NULL,
  source_url text NOT NULL,
  license_label text NOT NULL,
  license_url text,
  license_status text NOT NULL CHECK (license_status IN ('approved','review_required','permission_required')),
  imported boolean NOT NULL DEFAULT false,
  record_count integer NOT NULL DEFAULT 0 CHECK (record_count >= 0),
  source_sha256 char(64) NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  imported_at timestamptz
);

CREATE OR REPLACE FUNCTION qke_qul_guard_dataset_identity()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.source_sha256 IS DISTINCT FROM NEW.source_sha256
     OR OLD.resource_path IS DISTINCT FROM NEW.resource_path THEN
    RAISE EXCEPTION 'QUL dataset source identity is immutable; register a new dataset version.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qke_qul_dataset_identity ON qke_qul_datasets;
CREATE TRIGGER trg_qke_qul_dataset_identity
BEFORE UPDATE ON qke_qul_datasets
FOR EACH ROW EXECUTE FUNCTION qke_qul_guard_dataset_identity();

CREATE TABLE IF NOT EXISTS qke_qul_records (
  dataset_key text NOT NULL REFERENCES qke_qul_datasets(dataset_key) ON DELETE RESTRICT,
  record_key text NOT NULL,
  record_kind text NOT NULL CHECK (record_kind IN (
    'verse_text','word_text','verse_metadata','surah_metadata','division',
    'morphology','topic','similarity','mutashabihat','theme','other'
  )),
  edition_key text,
  surah_number smallint CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number smallint CHECK (ayah_number > 0),
  word_position smallint CHECK (word_position > 0),
  text_original text,
  text_search text,
  parent_key text,
  payload jsonb NOT NULL,
  PRIMARY KEY (dataset_key, record_key)
);

CREATE INDEX IF NOT EXISTS idx_qke_qul_records_verse
  ON qke_qul_records(surah_number, ayah_number, record_kind);
CREATE INDEX IF NOT EXISTS idx_qke_qul_records_word
  ON qke_qul_records(surah_number, ayah_number, word_position)
  WHERE word_position IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_qke_qul_records_edition
  ON qke_qul_records(edition_key, surah_number, ayah_number)
  WHERE edition_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_qke_qul_records_payload
  ON qke_qul_records USING gin(payload jsonb_path_ops);

CREATE OR REPLACE FUNCTION qke_qul_records_require_imported_dataset()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dataset_imported boolean; dataset_license text;
BEGIN
  SELECT imported, license_status INTO dataset_imported, dataset_license
  FROM qke_qul_datasets WHERE dataset_key = NEW.dataset_key;
  IF dataset_imported IS DISTINCT FROM true OR dataset_license IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'QUL dataset % is not approved for ingestion', NEW.dataset_key;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qke_qul_records_dataset_gate ON qke_qul_records;
CREATE TRIGGER trg_qke_qul_records_dataset_gate
BEFORE INSERT OR UPDATE ON qke_qul_records
FOR EACH ROW EXECUTE FUNCTION qke_qul_records_require_imported_dataset();

CREATE OR REPLACE FUNCTION qke_qul_reject_record_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'QUL source records are immutable; import a new source version instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_qke_qul_records_immutable ON qke_qul_records;
CREATE TRIGGER trg_qke_qul_records_immutable
BEFORE UPDATE OR DELETE ON qke_qul_records
FOR EACH ROW EXECUTE FUNCTION qke_qul_reject_record_mutation();

DROP TRIGGER IF EXISTS trg_qke_qul_records_immutable_truncate ON qke_qul_records;
CREATE TRIGGER trg_qke_qul_records_immutable_truncate
BEFORE TRUNCATE ON qke_qul_records
FOR EACH STATEMENT EXECUTE FUNCTION qke_qul_reject_record_mutation();

INSERT INTO qke_schema_migrations(version)
VALUES ('015_qul_unified_datasets')
ON CONFLICT DO NOTHING;

COMMIT;
