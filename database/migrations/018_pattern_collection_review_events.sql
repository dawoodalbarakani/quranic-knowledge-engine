BEGIN;

CREATE TABLE IF NOT EXISTS qke_pattern_collection_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES qke_pattern_collections(id) ON DELETE RESTRICT,
  previous_status text,
  new_status text NOT NULL CHECK (new_status IN ('draft','under_review','approved','published','rejected','retired')),
  reviewer_user_id uuid,
  reviewer_label text NOT NULL,
  rationale text NOT NULL CHECK (length(btrim(rationale)) BETWEEN 10 AND 4000),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qke_pattern_collection_review_events
  ON qke_pattern_collection_review_events(collection_id, created_at DESC, id DESC);

INSERT INTO qke_schema_migrations(version)
VALUES ('018_pattern_collection_review_events') ON CONFLICT DO NOTHING;

COMMIT;
