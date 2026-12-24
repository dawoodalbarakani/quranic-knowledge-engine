BEGIN;

-- Dataset rights are recorded separately from source citations. No dataset is
-- eligible for ingestion until its license and intended distribution are approved.
CREATE TABLE IF NOT EXISTS qke_morphology_source_datasets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES sources(id),
  dataset_key text NOT NULL,
  dataset_version text NOT NULL,
  license_status text NOT NULL DEFAULT 'pending'
    CHECK (license_status IN ('pending','approved','restricted','rejected')),
  commercial_use_allowed boolean,
  redistribution_allowed boolean,
  license_reviewed_at timestamptz,
  license_reviewed_by text,
  license_review_note text,
  terms_snapshot text,
  terms_url text,
  file_sha256 char(64),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, dataset_key, dataset_version),
  CHECK (license_status <> 'approved' OR
    (commercial_use_allowed IS NOT NULL AND redistribution_allowed IS NOT NULL AND license_reviewed_at IS NOT NULL AND license_reviewed_by IS NOT NULL))
);
ALTER TABLE qke_morphology_source_datasets DROP CONSTRAINT IF EXISTS qke_morphology_dataset_approved_rights_check;
ALTER TABLE qke_morphology_source_datasets ADD CONSTRAINT qke_morphology_dataset_approved_rights_check CHECK (license_status <> 'approved' OR (commercial_use_allowed IS TRUE AND redistribution_allowed IS TRUE AND license_reviewed_at IS NOT NULL AND license_reviewed_by IS NOT NULL));

ALTER TABLE word_analyses
  ADD COLUMN IF NOT EXISTS source_dataset_id uuid REFERENCES qke_morphology_source_datasets(id),
  ADD COLUMN IF NOT EXISTS source_record_key text,
  ADD COLUMN IF NOT EXISTS source_analysis_key text,
  ADD COLUMN IF NOT EXISTS source_version text,
  ADD COLUMN IF NOT EXISTS confidence numeric(5,4) CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS analysis_payload_sha256 char(64),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by text,
  ADD COLUMN IF NOT EXISTS review_rationale text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_word_analyses_source_record
  ON word_analyses(source_dataset_id, source_analysis_key)
  WHERE source_dataset_id IS NOT NULL AND source_analysis_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_word_analyses_occurrence_review
  ON word_analyses(word_occurrence_id, review_status);
CREATE INDEX IF NOT EXISTS idx_word_analyses_root_review
  ON word_analyses(root_id, review_status) WHERE root_id IS NOT NULL;

-- Stable coordinate identity is distinct from the mutable UUID row identifier.
ALTER TABLE quran_word_occurrences
  ADD COLUMN IF NOT EXISTS canonical_occurrence_key text;
UPDATE quran_word_occurrences wo
SET canonical_occurrence_key = concat(e.edition_key, ':', s.surah_number, ':', s.ayah_number, ':', wo.position)
FROM quran_verses s, quran_text_editions e
WHERE wo.verse_id = s.id AND wo.edition_id = e.id
  AND wo.canonical_occurrence_key IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_word_occurrence_canonical_key
  ON quran_word_occurrences(canonical_occurrence_key)
  WHERE canonical_occurrence_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS qke_morphology_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id uuid NOT NULL REFERENCES word_analyses(id),
  previous_status text CHECK (previous_status IS NULL OR previous_status IN ('unreviewed','suggested','reviewed','rejected')),
  new_status text NOT NULL CHECK (new_status IN ('unreviewed','suggested','reviewed','rejected')),
  reviewer_label text NOT NULL,
  rationale text NOT NULL,
  source_reference_id uuid REFERENCES source_references(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_qke_morphology_review_events_analysis
  ON qke_morphology_review_events(analysis_id, created_at DESC);

CREATE OR REPLACE FUNCTION qke_guard_reviewed_morphology() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE claim_status text; dataset_status text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.review_status IS DISTINCT FROM NEW.review_status THEN
    IF NEW.reviewed_by IS NULL OR btrim(NEW.reviewed_by) = '' OR NEW.review_rationale IS NULL OR btrim(NEW.review_rationale) = '' THEN
      RAISE EXCEPTION 'A morphology review decision requires reviewer attribution and rationale';
    END IF;
  END IF;
  IF NEW.review_status = 'reviewed' THEN
    IF NEW.source_claim_id IS NULL THEN
      RAISE EXCEPTION 'A reviewed morphology analysis requires a source claim';
    END IF;
    SELECT review_status INTO claim_status FROM knowledge_claims WHERE id = NEW.source_claim_id;
    IF claim_status IS DISTINCT FROM 'approved' THEN
      RAISE EXCEPTION 'A reviewed morphology analysis requires an approved source claim';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM claim_sources WHERE claim_id = NEW.source_claim_id) THEN
      RAISE EXCEPTION 'A reviewed morphology analysis requires at least one source reference';
    END IF;
    IF NEW.source_dataset_id IS NOT NULL THEN
      SELECT license_status INTO dataset_status FROM qke_morphology_source_datasets WHERE id = NEW.source_dataset_id;
      IF dataset_status IS DISTINCT FROM 'approved' THEN
        RAISE EXCEPTION 'A morphology dataset must have approved licensing before review';
      END IF;
    END IF;
    IF NEW.reviewed_at IS NULL THEN NEW.reviewed_at := now(); END IF;
    IF NEW.reviewed_by IS NULL OR btrim(NEW.reviewed_by) = '' OR NEW.review_rationale IS NULL OR btrim(NEW.review_rationale) = '' THEN
      RAISE EXCEPTION 'A reviewed morphology analysis requires reviewer attribution and rationale';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_qke_guard_reviewed_morphology ON word_analyses;
CREATE TRIGGER trg_qke_guard_reviewed_morphology
BEFORE INSERT OR UPDATE OF review_status, source_claim_id, source_dataset_id, reviewed_by, review_rationale
ON word_analyses FOR EACH ROW EXECUTE FUNCTION qke_guard_reviewed_morphology();

CREATE OR REPLACE FUNCTION qke_audit_morphology_review() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE source_ref uuid;
BEGIN
  SELECT source_reference_id INTO source_ref FROM claim_sources
  WHERE claim_id = NEW.source_claim_id ORDER BY source_reference_id LIMIT 1;
  IF TG_OP = 'INSERT' THEN
    IF NEW.review_status <> 'unreviewed' THEN
      INSERT INTO qke_morphology_review_events(analysis_id, previous_status, new_status, reviewer_label, rationale, source_reference_id)
      VALUES (NEW.id, NULL, NEW.review_status, COALESCE(NEW.reviewed_by, 'system'), COALESCE(NEW.review_rationale, 'Initial analysis state'), source_ref);
    END IF;
  ELSIF OLD.review_status IS DISTINCT FROM NEW.review_status THEN
    INSERT INTO qke_morphology_review_events(analysis_id, previous_status, new_status, reviewer_label, rationale, source_reference_id)
    VALUES (NEW.id, OLD.review_status, NEW.review_status, COALESCE(NEW.reviewed_by, 'system'),
      COALESCE(NEW.review_rationale, 'Review status changed'), source_ref);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_qke_audit_morphology_review ON word_analyses;
CREATE TRIGGER trg_qke_audit_morphology_review
AFTER INSERT OR UPDATE OF review_status ON word_analyses
FOR EACH ROW EXECUTE FUNCTION qke_audit_morphology_review();

CREATE OR REPLACE FUNCTION qke_prevent_morphology_review_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Morphology review events are immutable';
END;
$$;
DROP TRIGGER IF EXISTS trg_qke_immutable_morphology_review_event ON qke_morphology_review_events;
CREATE TRIGGER trg_qke_immutable_morphology_review_event
BEFORE UPDATE OR DELETE ON qke_morphology_review_events
FOR EACH ROW EXECUTE FUNCTION qke_prevent_morphology_review_event_mutation();

DROP VIEW IF EXISTS qke_reviewed_root_occurrences;
CREATE VIEW qke_reviewed_root_occurrences AS
 SELECT r.id AS root_id,r.root_text,wa.id AS analysis_id,wo.id AS word_occurrence_id,
 wo.canonical_occurrence_key,wo.source_text AS word_text,wo.position AS word_position,
 s.surah_number,s.ayah_number,wa.part_of_speech,wa.features,wa.source_claim_id,
 wa.source_dataset_id,wa.source_record_key,wa.source_version,wa.confidence,wa.review_status
 FROM word_analyses wa JOIN roots r ON r.id=wa.root_id
 JOIN quran_word_occurrences wo ON wo.id=wa.word_occurrence_id
 JOIN quran_verses s ON s.id=wo.verse_id
 JOIN knowledge_claims kc ON kc.id=wa.source_claim_id AND kc.review_status='approved'
 WHERE wa.review_status='reviewed'
   AND EXISTS (SELECT 1 FROM claim_sources cs WHERE cs.claim_id=kc.id)
   AND (wa.source_dataset_id IS NULL OR EXISTS (
     SELECT 1 FROM qke_morphology_source_datasets ds
     WHERE ds.id=wa.source_dataset_id AND ds.license_status='approved'
   ));

INSERT INTO qke_schema_migrations(version) VALUES ('006_morphology_provenance') ON CONFLICT DO NOTHING;
COMMIT;
