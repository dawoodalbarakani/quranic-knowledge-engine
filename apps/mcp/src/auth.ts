import { generatePrefixedToken, hashSecret, newId, sha256Hex } from './crypto.js';
import {
  normalizeScopes,
  permissionsToScopes,
  type McpDb,
  type McpPrincipal,
  type McpScope
} from './types.js';

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function loadUserWithRbac(
  db: McpDb,
  userId: string
): Promise<{ id: string; email: string; displayName: string; roles: string[]; permissions: string[] } | null> {
  const result = await db.query<{
    id: string;
    email: string;
    display_name: string;
    status: string;
    role_key: string | null;
    permission_key: string | null;
  }>(
    `SELECT u.id, u.email, u.display_name, u.status, r.role_key, p.permission_key
     FROM qke_users u
     LEFT JOIN qke_user_roles ur ON ur.user_id = u.id
     LEFT JOIN qke_roles r ON r.id = ur.role_id
     LEFT JOIN qke_role_permissions rp ON rp.role_id = ur.role_id
     LEFT JOIN qke_permissions p ON p.id = rp.permission_id
     WHERE u.id = $1 AND u.status = 'active'`,
    [userId]
  );
  if (result.rowCount === 0) return null;
  const first = result.rows[0]!;
  return {
    id: first.id,
    email: first.email,
    displayName: first.display_name,
    roles: [...new Set(result.rows.map((r) => r.role_key).filter((k): k is string => Boolean(k)))],
    permissions: [...new Set(result.rows.map((r) => r.permission_key).filter((k): k is string => Boolean(k)))]
  };
}

function intersectAllowedScopes(requested: McpScope[], userPermissions: string[]): McpScope[] {
  const maxAllowed = new Set(permissionsToScopes(userPermissions));
  return requested.filter((s) => maxAllowed.has(s));
}

export async function authenticateMcpRequest(
  db: McpDb,
  request: Request
): Promise<McpPrincipal | null> {
  const authHeader = request.headers.get('authorization')?.trim() ?? '';
  const apiKeyHeader = request.headers.get('x-api-key')?.trim() ?? '';

  let rawToken = '';
  let fromApiKeyHeader = false;
  if (/^Bearer\s+/i.test(authHeader)) {
    rawToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  } else if (apiKeyHeader) {
    rawToken = apiKeyHeader;
    fromApiKeyHeader = true;
  }
  if (!rawToken || rawToken.length < 24 || rawToken.length > 512) return null;

  const nowIso = new Date().toISOString();

  // 1) OAuth 2.1 access token (`midad_at_...`)
  if (!fromApiKeyHeader && rawToken.startsWith('midad_at_')) {
    const tokenHash = hashSecret(rawToken);
    const res = await db.query<Record<string, unknown>>(
      `SELECT t.id, t.client_id, t.user_id, t.scopes_json, t.expires_at, t.revoked_at,
              c.client_name, c.status AS client_status
       FROM qke_mcp_oauth_tokens t
       LEFT JOIN qke_mcp_oauth_clients c ON c.client_id = t.client_id
       WHERE t.token_sha256 = $1 AND t.token_type = 'access' LIMIT 1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row || row.revoked_at || String(row.expires_at) <= nowIso) return null;
    if (row.client_status && String(row.client_status) !== 'active') return null;

    const grantedScopes = normalizeScopes(parseStringArray(row.scopes_json), []);
    await db.query('UPDATE qke_mcp_oauth_tokens SET last_used_at = $1 WHERE id = $2', [nowIso, row.id]);

    if (!row.user_id) {
      // Confidential client_credentials service principal
      return {
        userId: `client:${String(row.client_id)}`,
        email: `${String(row.client_id)}@service.local`,
        displayName: String(row.client_name ?? row.client_id),
        roles: ['qke_mcp_service_client'],
        permissions: grantedScopes.includes('mcp:admin')
          ? ['qke.mcp.manage', 'qke.audit.read', 'qke.users.manage', 'qke.quran.import', 'qke.morphology.review.read', 'qke.morphology.review.decide', 'qke.morphology.license.review']
          : [],
        scopes: grantedScopes,
        authMethod: 'client_credentials',
        credentialId: String(row.id),
        clientId: String(row.client_id),
        clientName: String(row.client_name ?? row.client_id)
      };
    }

    const user = await loadUserWithRbac(db, String(row.user_id));
    if (!user) return null;
    return {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      roles: user.roles,
      permissions: user.permissions,
      scopes: intersectAllowedScopes(grantedScopes, user.permissions),
      authMethod: 'oauth2',
      credentialId: String(row.id),
      clientId: String(row.client_id),
      clientName: String(row.client_name ?? row.client_id)
    };
  }

  // 2) MCP API key or Bearer PAT (`midad_sk_...` or `midad_pat_...`)
  if (rawToken.startsWith('midad_sk_') || rawToken.startsWith('midad_pat_') || fromApiKeyHeader) {
    const keyHash = hashSecret(rawToken);
    const res = await db.query<Record<string, unknown>>(
      `SELECT id, label, owner_user_id, token_kind, scopes_json, status, expires_at, revoked_at
       FROM qke_mcp_api_keys
       WHERE key_sha256 = $1 LIMIT 1`,
      [keyHash]
    );
    const row = res.rows[0];
    if (!row || String(row.status) !== 'active' || row.revoked_at) return null;
    if (row.expires_at && String(row.expires_at) <= nowIso) return null;

    const user = await loadUserWithRbac(db, String(row.owner_user_id));
    if (!user) return null;
    const requestedScopes = normalizeScopes(parseStringArray(row.scopes_json), []);
    await db.query('UPDATE qke_mcp_api_keys SET last_used_at = $1 WHERE id = $2', [nowIso, row.id]);

    return {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      roles: user.roles,
      permissions: user.permissions,
      scopes: intersectAllowedScopes(requestedScopes, user.permissions),
      authMethod: row.token_kind === 'bearer_pat' ? 'bearer_pat' : 'api_key',
      credentialId: String(row.id),
      clientName: String(row.label)
    };
  }

  // 3) Existing Midad reviewer session Bearer token (`qke_auth_sessions`)
  const sessionHash = sha256Hex(rawToken);
  const sessRes = await db.query<Record<string, unknown>>(
    `SELECT id, user_id, expires_at, revoked_at
     FROM qke_auth_sessions
     WHERE token_sha256 = $1 LIMIT 1`,
    [sessionHash]
  );
  const sess = sessRes.rows[0];
  if (!sess || sess.revoked_at || String(sess.expires_at) <= nowIso) return null;

  const user = await loadUserWithRbac(db, String(sess.user_id));
  if (!user) return null;
  await db.query('UPDATE qke_auth_sessions SET last_seen_at = $1 WHERE id = $2', [nowIso, sess.id]);

  return {
    userId: user.id,
    email: user.email,
    displayName: user.displayName,
    roles: user.roles,
    permissions: user.permissions,
    scopes: permissionsToScopes(user.permissions),
    authMethod: 'session_bearer',
    credentialId: String(sess.id),
    clientName: 'Reviewer Session Bearer'
  };
}

export async function createApiKey(
  db: McpDb,
  params: {
    label: string;
    ownerUserId: string;
    createdByUserId: string;
    tokenKind: 'api_key' | 'bearer_pat';
    scopes: McpScope[];
    expiresInDays?: number | null;
  }
) {
  const prefixTag = params.tokenKind === 'bearer_pat' ? 'midad_pat_' : 'midad_sk_';
  const rawSecret = generatePrefixedToken(prefixTag, 28);
  const displayPrefix = `${rawSecret.slice(0, prefixTag.length + 6)}…${rawSecret.slice(-4)}`;
  const id = newId();
  const nowIso = new Date().toISOString();
  const expiresAt =
    params.expiresInDays && params.expiresInDays > 0
      ? new Date(Date.now() + Math.min(3650, params.expiresInDays) * 86_400_000).toISOString()
      : null;

  await db.query(
    `INSERT INTO qke_mcp_api_keys
     (id, label, owner_user_id, key_prefix, key_sha256, token_kind, scopes_json, status, expires_at, created_by_user_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10)`,
    [
      id,
      params.label.trim().slice(0, 120),
      params.ownerUserId,
      displayPrefix,
      hashSecret(rawSecret),
      params.tokenKind,
      JSON.stringify(params.scopes),
      expiresAt,
      params.createdByUserId,
      nowIso
    ]
  );

  return {
    id,
    label: params.label.trim().slice(0, 120),
    tokenKind: params.tokenKind,
    keyPrefix: displayPrefix,
    secret: rawSecret,
    scopes: params.scopes,
    status: 'active' as const,
    expiresAt,
    createdAt: nowIso
  };
}

export async function listApiKeys(db: McpDb) {
  const res = await db.query<Record<string, unknown>>(
    `SELECT k.id, k.label, k.owner_user_id, u.email AS owner_email, u.display_name AS owner_name,
            k.key_prefix, k.token_kind, k.scopes_json, k.status, k.expires_at,
            k.last_used_at, k.revoked_at, k.created_at
     FROM qke_mcp_api_keys k
     LEFT JOIN qke_users u ON u.id = k.owner_user_id
     ORDER BY k.created_at DESC`
  );
  return res.rows.map((row) => ({
    id: String(row.id),
    label: String(row.label),
    owner_user_id: String(row.owner_user_id),
    owner_email: row.owner_email ? String(row.owner_email) : null,
    owner_name: row.owner_name ? String(row.owner_name) : null,
    key_prefix: String(row.key_prefix),
    token_kind: String(row.token_kind),
    scopes: parseStringArray(row.scopes_json),
    status: String(row.status),
    expires_at: row.expires_at ? String(row.expires_at) : null,
    last_used_at: row.last_used_at ? String(row.last_used_at) : null,
    revoked_at: row.revoked_at ? String(row.revoked_at) : null,
    created_at: String(row.created_at)
  }));
}

export async function updateApiKeyStatus(
  db: McpDb,
  id: string,
  status: 'active' | 'disabled' | 'revoked'
): Promise<boolean> {
  const revokedAt = status === 'revoked' ? new Date().toISOString() : null;
  const res = await db.query(
    status === 'revoked'
      ? "UPDATE qke_mcp_api_keys SET status = 'revoked', revoked_at = $1 WHERE id = $2"
      : "UPDATE qke_mcp_api_keys SET status = $1 WHERE id = $2 AND status <> 'revoked'",
    status === 'revoked' ? [revokedAt, id] : [status, id]
  );
  return res.rowCount > 0;
}
