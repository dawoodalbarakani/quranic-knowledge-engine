-- 012_mcp_server.sql
-- Full administrative MCP server governance, API keys, OAuth 2.1, tool policies,
-- confirmation tokens, and immutable audit logs (dual-driver compatible design).

INSERT INTO qke_permissions (permission_key, description) VALUES
  ('qke.mcp.manage', 'Manage MCP server credentials, OAuth 2.1 clients, tool policies, and confirmations'),
  ('qke.audit.read', 'Read immutable MCP audit logs and governance events')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO qke_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM qke_roles r
CROSS JOIN qke_permissions p
WHERE r.role_key = 'qke_administrator'
  AND p.permission_key IN ('qke.mcp.manage', 'qke.audit.read')
ON CONFLICT (role_id, permission_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS qke_mcp_api_keys (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  owner_user_id UUID NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  key_prefix TEXT NOT NULL,
  key_sha256 TEXT NOT NULL UNIQUE,
  token_kind TEXT NOT NULL DEFAULT 'api_key' CHECK (token_kind IN ('api_key', 'bearer_pat')),
  scopes_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked')),
  expires_at TEXT,
  last_used_at TEXT,
  revoked_at TEXT,
  created_by_user_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_oauth_clients (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  client_name TEXT NOT NULL,
  client_type TEXT NOT NULL DEFAULT 'public' CHECK (client_type IN ('public', 'confidential')),
  client_secret_sha256 TEXT,
  redirect_uris_json TEXT NOT NULL DEFAULT '[]',
  grant_types_json TEXT NOT NULL DEFAULT '["authorization_code","refresh_token"]',
  allowed_scopes_json TEXT NOT NULL DEFAULT '["quran:read","search:read","collections:read"]',
  registration_source TEXT NOT NULL DEFAULT 'admin' CHECK (registration_source IN ('admin', 'dcr', 'cimd')),
  metadata_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked')),
  created_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_oauth_codes (
  code_sha256 TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  resource TEXT,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL DEFAULT 'S256',
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_oauth_tokens (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  token_type TEXT NOT NULL CHECK (token_type IN ('access', 'refresh')),
  token_sha256 TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL,
  user_id UUID REFERENCES qke_users(id) ON DELETE CASCADE,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  resource TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  replaced_by_token_id TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_tool_policies (
  tool_name TEXT PRIMARY KEY,
  domain TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  requires_confirmation INTEGER NOT NULL DEFAULT 0 CHECK (requires_confirmation IN (0, 1)),
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_confirmations (
  id TEXT PRIMARY KEY,
  token_sha256 TEXT NOT NULL UNIQUE,
  actor_user_id TEXT,
  actor_label TEXT,
  client_name TEXT,
  tool_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  preview_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'cancelled', 'expired')),
  result_json TEXT,
  expires_at TEXT NOT NULL,
  resolved_by_user_id TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS qke_mcp_audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_label TEXT,
  auth_method TEXT NOT NULL,
  client_name TEXT,
  tool_name TEXT NOT NULL,
  action_kind TEXT NOT NULL DEFAULT 'tool_call',
  scopes_json TEXT NOT NULL DEFAULT '[]',
  input_summary_json TEXT NOT NULL DEFAULT '{}',
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'denied', 'dry_run', 'error')),
  error_message TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mcp_api_keys_owner ON qke_mcp_api_keys(owner_user_id, status);
CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_family ON qke_mcp_oauth_tokens(family_id, token_type);
CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_client ON qke_mcp_oauth_tokens(client_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_mcp_confirmations_status ON qke_mcp_confirmations(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_mcp_audit_created ON qke_mcp_audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_mcp_audit_tool ON qke_mcp_audit_logs(tool_name, outcome);
