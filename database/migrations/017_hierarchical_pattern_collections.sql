BEGIN;
ALTER TABLE qke_pattern_collections
  ADD COLUMN IF NOT EXISTS parent_collection_id uuid
    REFERENCES qke_pattern_collections(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_qke_pattern_collections_parent
  ON qke_pattern_collections(parent_collection_id);
CREATE TABLE IF NOT EXISTS qke_pattern_collection_qul_verses (
  collection_id uuid NOT NULL REFERENCES qke_pattern_collections(id) ON DELETE CASCADE,
  dataset_key text NOT NULL,
  record_key text NOT NULL,
  surah_number smallint NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number smallint NOT NULL CHECK (ayah_number > 0),
  match_excerpt text,
  match_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  position integer NOT NULL CHECK (position > 0),
  PRIMARY KEY (collection_id, dataset_key, record_key),
  UNIQUE (collection_id, position),
  FOREIGN KEY (dataset_key, record_key)
    REFERENCES qke_qul_records(dataset_key, record_key) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_qke_pattern_qul_verses_location
  ON qke_pattern_collection_qul_verses(surah_number, ayah_number);
CREATE OR REPLACE FUNCTION qke_pattern_collection_guard_parent()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_exists boolean;
BEGIN
  IF NEW.parent_collection_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.parent_collection_id = NEW.id THEN
    RAISE EXCEPTION 'A pattern collection cannot be its own parent.';
  END IF;
  SELECT EXISTS (SELECT 1 FROM qke_pattern_collections WHERE id=NEW.parent_collection_id)
    INTO parent_exists;
  IF NOT parent_exists THEN RAISE EXCEPTION 'Parent pattern collection does not exist.'; END IF;
  IF TG_OP='UPDATE' AND NEW.parent_collection_id IS DISTINCT FROM OLD.parent_collection_id THEN
    IF EXISTS (
      WITH RECURSIVE descendants(id) AS (
        SELECT id FROM qke_pattern_collections WHERE parent_collection_id=NEW.id
        UNION ALL
        SELECT c.id FROM qke_pattern_collections c
          JOIN descendants d ON c.parent_collection_id=d.id
      )
      SELECT 1 FROM descendants WHERE id=NEW.parent_collection_id
    ) THEN RAISE EXCEPTION 'Pattern hierarchy cycle detected.'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_qke_pattern_collection_parent ON qke_pattern_collections;
CREATE TRIGGER trg_qke_pattern_collection_parent
BEFORE INSERT OR UPDATE OF parent_collection_id ON qke_pattern_collections
FOR EACH ROW EXECUTE FUNCTION qke_pattern_collection_guard_parent();
INSERT INTO qke_schema_migrations(version)
VALUES ('017_hierarchical_pattern_collections') ON CONFLICT DO NOTHING;
COMMIT;