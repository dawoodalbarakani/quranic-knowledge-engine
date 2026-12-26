BEGIN;

CREATE TABLE qke_uthmani_seed_manifest (
  dataset_key text PRIMARY KEY,
  import_batch_id uuid NOT NULL UNIQUE REFERENCES import_batches(id) ON DELETE RESTRICT,
  edition_id uuid NOT NULL UNIQUE REFERENCES quran_text_editions(id) ON DELETE RESTRICT,
  verses_source_sha256 char(64) NOT NULL CHECK (verses_source_sha256 ~ '^[0-9a-f]{64}$'),
  words_source_sha256 char(64) NOT NULL CHECK (words_source_sha256 ~ '^[0-9a-f]{64}$'),
  shards_sha256 char(64) NOT NULL CHECK (shards_sha256 ~ '^[0-9a-f]{64}$'),
  verse_record_count integer NOT NULL CHECK (verse_record_count = 6236),
  word_record_count integer NOT NULL CHECK (word_record_count = 83668),
  source_identity_status text NOT NULL DEFAULT 'pending_review'
    CHECK (source_identity_status IN ('pending_review','verified')),
  license_status text NOT NULL DEFAULT 'unknown_pending_review'
    CHECK (license_status IN ('unknown_pending_review','approved','restricted','rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION qke_reject_immutable_uthmani_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Uthmani source records are immutable; publish a new dataset version instead.'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER qke_immutable_uthmani_manifest
  BEFORE UPDATE OR DELETE ON qke_uthmani_seed_manifest
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_manifest_truncate
  BEFORE TRUNCATE ON qke_uthmani_seed_manifest
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();

CREATE OR REPLACE FUNCTION qke_protect_uthmani_seed_batch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM qke_uthmani_seed_manifest WHERE import_batch_id = OLD.id) THEN
    RAISE EXCEPTION 'The immutable Uthmani seed batch cannot be changed or deleted.'
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER qke_immutable_uthmani_import_batch
  BEFORE UPDATE OR DELETE ON import_batches
  FOR EACH ROW EXECUTE FUNCTION qke_protect_uthmani_seed_batch();

CREATE TRIGGER qke_immutable_uthmani_surahs
  BEFORE UPDATE OR DELETE ON quran_surahs
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_surahs_truncate
  BEFORE TRUNCATE ON quran_surahs
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_verses_canonical
  BEFORE UPDATE OR DELETE ON quran_verses
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_verses_canonical_truncate
  BEFORE TRUNCATE ON quran_verses
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_occurrences
  BEFORE UPDATE OR DELETE ON quran_word_occurrences
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_occurrences_truncate
  BEFORE TRUNCATE ON quran_word_occurrences
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();

CREATE OR REPLACE FUNCTION qke_reject_immutable_uthmani_verse_text_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.text_original IS DISTINCT FROM OLD.text_original THEN
    RAISE EXCEPTION 'Uthmani verse text is immutable; publish a new edition instead.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER qke_immutable_uthmani_verse_texts
  BEFORE UPDATE OR DELETE ON quran_verse_texts
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_uthmani_verse_text_mutation();
CREATE TRIGGER qke_immutable_uthmani_verse_texts_truncate
  BEFORE TRUNCATE ON quran_verse_texts
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();

CREATE TRIGGER qke_immutable_uthmani_verses
  BEFORE UPDATE OR DELETE ON qke_staging_verse_records
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_words
  BEFORE UPDATE OR DELETE ON qke_staging_word_records
  FOR EACH ROW EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_verses_truncate
  BEFORE TRUNCATE ON qke_staging_verse_records
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_words_truncate
  BEFORE TRUNCATE ON qke_staging_word_records
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();

CREATE OR REPLACE FUNCTION qke_reject_uthmani_search_source_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Uthmani search source text cannot be deleted.'
      USING ERRCODE = '55000';
  END IF;
  IF NEW.text_original IS DISTINCT FROM OLD.text_original THEN
    RAISE EXCEPTION 'Uthmani original text is immutable; only search projections may be rebuilt.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER qke_immutable_uthmani_search_verses
  BEFORE UPDATE OR DELETE ON qke_search_verse_documents
  FOR EACH ROW EXECUTE FUNCTION qke_reject_uthmani_search_source_mutation();
CREATE TRIGGER qke_immutable_uthmani_search_words
  BEFORE UPDATE OR DELETE ON qke_search_word_documents
  FOR EACH ROW EXECUTE FUNCTION qke_reject_uthmani_search_source_mutation();

CREATE TRIGGER qke_immutable_uthmani_search_verses_truncate
  BEFORE TRUNCATE ON qke_search_verse_documents
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();
CREATE TRIGGER qke_immutable_uthmani_search_words_truncate
  BEFORE TRUNCATE ON qke_search_word_documents
  FOR EACH STATEMENT EXECUTE FUNCTION qke_reject_immutable_uthmani_mutation();

INSERT INTO qke_schema_migrations(version)
VALUES ('014_immutable_uthmani_seed')
ON CONFLICT DO NOTHING;

COMMIT;
