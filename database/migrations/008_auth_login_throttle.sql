BEGIN;
CREATE TABLE IF NOT EXISTS qke_auth_login_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email_hash char(64) NOT NULL,
 ip_hash char(64) NOT NULL,
 attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_qke_login_attempt_email_time ON qke_auth_login_attempts(email_hash,attempted_at DESC);
CREATE INDEX IF NOT EXISTS idx_qke_login_attempt_ip_time ON qke_auth_login_attempts(ip_hash,attempted_at DESC);
ALTER TABLE qke_users DROP COLUMN IF EXISTS failed_login_count;
ALTER TABLE qke_users DROP COLUMN IF EXISTS locked_until;
INSERT INTO qke_schema_migrations(version) VALUES ('008_auth_login_throttle') ON CONFLICT DO NOTHING;
COMMIT;
