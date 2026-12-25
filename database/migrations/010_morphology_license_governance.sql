BEGIN;
ALTER TABLE qke_morphology_source_datasets ADD COLUMN IF NOT EXISTS license_reviewed_by_user_id uuid REFERENCES qke_users(id) ON DELETE SET NULL, ADD COLUMN IF NOT EXISTS license_review_rationale text;
ALTER TABLE qke_morphology_source_datasets DROP CONSTRAINT IF EXISTS qke_morphology_dataset_approved_rights_check;
ALTER TABLE qke_morphology_source_datasets ADD CONSTRAINT qke_morphology_dataset_approved_rights_check CHECK (license_status <> 'approved' OR (commercial_use_allowed IS TRUE AND redistribution_allowed IS TRUE AND license_reviewed_at IS NOT NULL AND license_reviewed_by IS NOT NULL AND license_reviewed_by_user_id IS NOT NULL AND license_review_rationale IS NOT NULL AND length(btrim(license_review_rationale)) >= 10 AND terms_url IS NOT NULL AND length(btrim(terms_url)) > 0 AND terms_snapshot IS NOT NULL AND length(btrim(terms_snapshot)) >= 20));
INSERT INTO qke_permissions(permission_key,description) VALUES ('qke.morphology.license.review','Review and decide morphology dataset license eligibility') ON CONFLICT DO NOTHING;
DELETE FROM qke_role_permissions rp USING qke_permissions p,qke_roles r WHERE rp.permission_id=p.id AND rp.role_id=r.id AND p.permission_key='qke.morphology.license.review' AND r.role_key<>'qke_administrator';
INSERT INTO qke_role_permissions(role_id,permission_id) SELECT r.id,p.id FROM qke_roles r CROSS JOIN qke_permissions p WHERE r.role_key='qke_administrator' AND p.permission_key='qke.morphology.license.review' ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS qke_morphology_license_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),dataset_id uuid NOT NULL REFERENCES qke_morphology_source_datasets(id),previous_status text CHECK(previous_status IS NULL OR previous_status IN ('pending','approved','restricted','rejected')),new_status text NOT NULL CHECK(new_status IN ('pending','approved','restricted','rejected')),commercial_use_allowed boolean,redistribution_allowed boolean,terms_url text NOT NULL,terms_snapshot text NOT NULL,reviewer_user_id uuid NOT NULL REFERENCES qke_users(id) ON DELETE RESTRICT,reviewer_label text NOT NULL,rationale text NOT NULL CHECK(length(btrim(rationale)) BETWEEN 10 AND 4000),created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_qke_morphology_license_events_dataset ON qke_morphology_license_events(dataset_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_qke_morphology_license_events_reviewer ON qke_morphology_license_events(reviewer_user_id,created_at DESC);
CREATE OR REPLACE FUNCTION qke_audit_morphology_license() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE reviewer_id uuid; reviewer_name text; rationale_text text;
BEGIN
 IF OLD.license_status IS NOT DISTINCT FROM NEW.license_status AND OLD.commercial_use_allowed IS NOT DISTINCT FROM NEW.commercial_use_allowed AND OLD.redistribution_allowed IS NOT DISTINCT FROM NEW.redistribution_allowed AND OLD.terms_url IS NOT DISTINCT FROM NEW.terms_url AND OLD.terms_snapshot IS NOT DISTINCT FROM NEW.terms_snapshot AND OLD.license_reviewed_by_user_id IS NOT DISTINCT FROM NEW.license_reviewed_by_user_id AND OLD.license_review_rationale IS NOT DISTINCT FROM NEW.license_review_rationale THEN RETURN NEW; END IF;
 reviewer_id:=NULLIF(current_setting('qke.license_reviewer_user_id',true),'')::uuid; reviewer_name:=NULLIF(current_setting('qke.license_reviewer_label',true),''); rationale_text:=NULLIF(btrim(NEW.license_review_rationale),'');
 IF reviewer_id IS NULL OR reviewer_name IS NULL OR length(rationale_text)<10 THEN RAISE EXCEPTION 'A license decision requires authenticated reviewer identity and rationale'; END IF;
 IF NEW.license_reviewed_by_user_id IS DISTINCT FROM reviewer_id THEN RAISE EXCEPTION 'License reviewer identity does not match the authenticated reviewer'; END IF;
 INSERT INTO qke_morphology_license_events(dataset_id,previous_status,new_status,commercial_use_allowed,redistribution_allowed,terms_url,terms_snapshot,reviewer_user_id,reviewer_label,rationale) VALUES(NEW.id,OLD.license_status,NEW.license_status,NEW.commercial_use_allowed,NEW.redistribution_allowed,NEW.terms_url,NEW.terms_snapshot,reviewer_id,reviewer_name,rationale_text);
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_qke_audit_morphology_license ON qke_morphology_source_datasets;
CREATE TRIGGER trg_qke_audit_morphology_license AFTER UPDATE OF license_status,commercial_use_allowed,redistribution_allowed,terms_url,terms_snapshot,license_reviewed_by_user_id,license_review_rationale ON qke_morphology_source_datasets FOR EACH ROW EXECUTE FUNCTION qke_audit_morphology_license();
CREATE OR REPLACE FUNCTION qke_prevent_morphology_license_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Morphology license events are immutable'; END $$;
DROP TRIGGER IF EXISTS trg_qke_immutable_morphology_license_event ON qke_morphology_license_events;
CREATE TRIGGER trg_qke_immutable_morphology_license_event BEFORE UPDATE OR DELETE ON qke_morphology_license_events FOR EACH ROW EXECUTE FUNCTION qke_prevent_morphology_license_event_mutation();
INSERT INTO qke_schema_migrations(version) VALUES ('010_morphology_license_governance') ON CONFLICT DO NOTHING;
COMMIT;
