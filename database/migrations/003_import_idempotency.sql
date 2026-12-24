BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS uq_import_batches_source_sha256
  ON import_batches(source_sha256);
INSERT INTO qke_schema_migrations(version)
VALUES ('003_import_idempotency')
ON CONFLICT DO NOTHING;
COMMIT;
