-- 013_administrator_import_and_user_management.sql
-- Keep PostgreSQL RBAC aligned with the canonical administrator role.
-- Earlier PostgreSQL seeds omitted these two permissions, so existing
-- qke_administrator accounts were incorrectly denied archive imports and user management.

BEGIN;

INSERT INTO qke_permissions (permission_key, description) VALUES
  ('qke.quran.import', 'Validate and import verified Quran JSON archives'),
  ('qke.users.manage', 'Manage reviewer accounts, status, and role assignments')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO qke_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM qke_roles r
CROSS JOIN qke_permissions p
WHERE r.role_key = 'qke_administrator'
  AND p.permission_key IN ('qke.quran.import', 'qke.users.manage')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO qke_schema_migrations (version)
VALUES ('013_administrator_import_and_user_management')
ON CONFLICT (version) DO NOTHING;

COMMIT;
