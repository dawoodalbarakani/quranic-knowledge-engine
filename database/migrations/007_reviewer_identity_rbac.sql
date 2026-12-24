BEGIN;
CREATE TABLE IF NOT EXISTS qke_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, display_name text NOT NULL,
 password_hash text NOT NULL, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
 password_changed_at timestamptz NOT NULL DEFAULT now(), last_login_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(email=lower(btrim(email))), CHECK(length(email) BETWEEN 3 AND 320),
 CHECK(length(btrim(display_name)) BETWEEN 1 AND 160)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_qke_users_email ON qke_users(email);
CREATE TABLE IF NOT EXISTS qke_roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), role_key text NOT NULL UNIQUE,
 name text NOT NULL, description text, is_system boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qke_permissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), permission_key text NOT NULL UNIQUE, description text NOT NULL
);
CREATE TABLE IF NOT EXISTS qke_user_roles (
 user_id uuid NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
 role_id uuid NOT NULL REFERENCES qke_roles(id) ON DELETE RESTRICT,
 granted_at timestamptz NOT NULL DEFAULT now(), granted_by uuid REFERENCES qke_users(id), PRIMARY KEY(user_id,role_id)
);
CREATE TABLE IF NOT EXISTS qke_role_permissions (
 role_id uuid NOT NULL REFERENCES qke_roles(id) ON DELETE CASCADE,
 permission_id uuid NOT NULL REFERENCES qke_permissions(id) ON DELETE CASCADE, PRIMARY KEY(role_id,permission_id)
);
CREATE TABLE IF NOT EXISTS qke_auth_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
 token_sha256 char(64) NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, revoked_at timestamptz, user_agent text, ip_address inet,
 CHECK(expires_at>created_at)
);
CREATE INDEX IF NOT EXISTS idx_qke_auth_sessions_user_active ON qke_auth_sessions(user_id,expires_at) WHERE revoked_at IS NULL;
INSERT INTO qke_permissions(permission_key,description) VALUES
 ('qke.morphology.review.read','Read morphology review queue and audit history'),
 ('qke.morphology.review.decide','Submit morphology review decisions') ON CONFLICT DO NOTHING;
INSERT INTO qke_roles(role_key,name,description) VALUES
 ('morphology_reviewer','Morphology reviewer','Can inspect morphology analyses and provenance'),
 ('senior_morphology_reviewer','Senior morphology reviewer','Can inspect and decide morphology reviews'),
 ('qke_administrator','QKE administrator','Administrative access to QKE reviewer workflows') ON CONFLICT DO NOTHING;
INSERT INTO qke_role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM qke_roles r CROSS JOIN qke_permissions p
 WHERE (r.role_key='morphology_reviewer' AND p.permission_key='qke.morphology.review.read')
 OR (r.role_key IN ('senior_morphology_reviewer','qke_administrator') AND p.permission_key IN ('qke.morphology.review.read','qke.morphology.review.decide'))
 ON CONFLICT DO NOTHING;
INSERT INTO qke_schema_migrations(version) VALUES ('007_reviewer_identity_rbac') ON CONFLICT DO NOTHING;
COMMIT;
