BEGIN;
ALTER TABLE qke_morphology_review_events
  ADD COLUMN IF NOT EXISTS reviewer_user_id uuid REFERENCES qke_users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_qke_morphology_review_events_reviewer
  ON qke_morphology_review_events(reviewer_user_id, created_at DESC)
  WHERE reviewer_user_id IS NOT NULL;
CREATE OR REPLACE FUNCTION qke_audit_morphology_review() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE source_ref uuid; reviewer_id uuid;
BEGIN
  SELECT source_reference_id INTO source_ref FROM claim_sources
  WHERE claim_id = NEW.source_claim_id ORDER BY source_reference_id LIMIT 1;
  reviewer_id := NULLIF(current_setting('qke.reviewer_user_id', true), '')::uuid;
  IF TG_OP = 'INSERT' THEN
    IF NEW.review_status <> 'unreviewed' THEN
      INSERT INTO qke_morphology_review_events(analysis_id, previous_status, new_status, reviewer_label, rationale, source_reference_id, reviewer_user_id)
      VALUES (NEW.id, NULL, NEW.review_status, COALESCE(NEW.reviewed_by, 'system'), COALESCE(NEW.review_rationale, 'Initial analysis state'), source_ref, reviewer_id);
    END IF;
  ELSIF OLD.review_status IS DISTINCT FROM NEW.review_status THEN
    INSERT INTO qke_morphology_review_events(analysis_id, previous_status, new_status, reviewer_label, rationale, source_reference_id, reviewer_user_id)
    VALUES (NEW.id, OLD.review_status, NEW.review_status, COALESCE(NEW.reviewed_by, 'system'),
      COALESCE(NEW.review_rationale, 'Review status changed'), source_ref, reviewer_id);
  END IF;
  RETURN NEW;
END;
$$;
INSERT INTO qke_schema_migrations(version) VALUES ('009_morphology_decision_identity') ON CONFLICT DO NOTHING;
COMMIT;
