import {
  escapeHtml,
  generatePrefixedToken,
  hashSecret,
  newId,
  timingSafeEqualStr,
  verifyPkceS256
} from './crypto.js';
import { loadUserWithRbac } from './auth.js';
import {
  ALL_MCP_SCOPES,
  DEFAULT_DCR_SCOPES,
  SCOPE_INFO,
  normalizeScopes,
  permissionsToScopes,
  type McpDb,
  type McpScope
} from './types.js';

const AUTH_CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TOKEN_TTL_SEC = 3600;
const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 3600;

export function getPublicBaseUrl(fallbackRequestUrl?: string): string {
  const configured = (process.env.QKE_MCP_PUBLIC_URL || process.env.APP_URL || '').trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (fallbackRequestUrl) {
    try {
      return new URL(fallbackRequestUrl).origin;
    } catch {
      // ignore
    }
  }
  return `http://127.0.0.1:${process.env.QKE_MCP_PORT || 3100}`;
}

export function getProtectedResourceMetadata(baseUrl: string) {
  const clean = baseUrl.replace(/\/+$/, '');
  return {
    resource: `${clean}/mcp`,
    authorization_servers: [clean],
    scopes_supported: [...ALL_MCP_SCOPES],
    bearer_methods_supported: ['header'],
    resource_documentation: `${clean}/ar/admin/mcp`
  };
}

export function getAuthorizationServerMetadata(baseUrl: string) {
  const clean = baseUrl.replace(/\/+$/, '');
  return {
    issuer: clean,
    authorization_endpoint: `${clean}/oauth/authorize`,
    token_endpoint: `${clean}/oauth/token`,
    registration_endpoint: `${clean}/oauth/register`,
    revocation_endpoint: `${clean}/oauth/revoke`,
    introspection_endpoint: `${clean}/oauth/introspect`,
    scopes_supported: [...ALL_MCP_SCOPES],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: process.env.QKE_MCP_ENABLE_CIMD !== 'false',
    service_documentation: `${clean}/ar/admin/mcp`
  };
}

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function isValidRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.hash) return false;
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
    }
    // Allow native desktop custom URI schemes (e.g., cursor://, vscode://, claude://) for local MCP apps
    if (/^[a-z][a-z0-9+.-]*:$/i.test(parsed.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:'].includes(parsed.protocol)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isSafeClientInfoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
    }
    return false;
  } catch {
    return false;
  }
}

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface OAuthClientRecord {
  id: string;
  client_id: string;
  client_name: string;
  client_type: 'public' | 'confidential';
  client_secret_sha256: string | null;
  redirect_uris: string[];
  grant_types: string[];
  allowed_scopes: McpScope[];
  registration_source: 'admin' | 'dcr' | 'cimd';
  metadata_url: string | null;
  status: 'active' | 'disabled' | 'revoked';
  created_at: string;
  updated_at: string;
}

function mapClientRow(row: Record<string, unknown>): OAuthClientRecord {
  return {
    id: String(row.id),
    client_id: String(row.client_id),
    client_name: String(row.client_name),
    client_type: row.client_type === 'confidential' ? 'confidential' : 'public',
    client_secret_sha256: row.client_secret_sha256 ? String(row.client_secret_sha256) : null,
    redirect_uris: parseJsonArray(row.redirect_uris_json),
    grant_types: parseJsonArray(row.grant_types_json),
    allowed_scopes: normalizeScopes(parseJsonArray(row.allowed_scopes_json), DEFAULT_DCR_SCOPES),
    registration_source:
      row.registration_source === 'dcr' || row.registration_source === 'cimd' ? row.registration_source : 'admin',
    metadata_url: row.metadata_url ? String(row.metadata_url) : null,
    status: row.status === 'disabled' || row.status === 'revoked' ? row.status : 'active',
    created_at: String(row.created_at),
    updated_at: String(row.updated_at)
  };
}

export async function getOAuthClient(db: McpDb, clientId: string): Promise<OAuthClientRecord | null> {
  const res = await db.query<Record<string, unknown>>(
    'SELECT * FROM qke_mcp_oauth_clients WHERE client_id = $1 LIMIT 1',
    [clientId]
  );
  return res.rows[0] ? mapClientRow(res.rows[0]) : null;
}

export async function listOAuthClients(db: McpDb): Promise<Array<Omit<OAuthClientRecord, 'client_secret_sha256'>>> {
  const res = await db.query<Record<string, unknown>>(
    'SELECT * FROM qke_mcp_oauth_clients ORDER BY updated_at DESC'
  );
  return res.rows.map((r) => {
    const mapped = mapClientRow(r);
    const { client_secret_sha256: _hidden, ...safe } = mapped;
    return safe;
  });
}

export async function createOAuthClient(
  db: McpDb,
  params: {
    clientName: string;
    clientType: 'public' | 'confidential';
    redirectUris: string[];
    allowedScopes: McpScope[];
    grantTypes?: string[];
    registrationSource?: 'admin' | 'dcr' | 'cimd';
    clientIdOverride?: string;
    metadataUrl?: string | null;
    createdByUserId?: string | null;
  }
) {
  const redirectUris = [...new Set(params.redirectUris.map((u) => u.trim()).filter(Boolean))];
  if (params.grantTypes?.includes('authorization_code') !== false && redirectUris.length === 0) {
    throw Object.assign(new Error('At least one valid redirect_uri is required.'), { status: 400 });
  }
  for (const uri of redirectUris) {
    if (!isValidRedirectUri(uri)) {
      throw Object.assign(new Error(`Invalid redirect_uri: ${uri}`), { status: 400 });
    }
  }

  const clientId = params.clientIdOverride ?? `midad_cli_${newId().replace(/-/g, '').slice(0, 20)}`;
  const rawSecret = params.clientType === 'confidential' ? generatePrefixedToken('midad_cs_', 28) : undefined;
  const grantTypes = params.grantTypes && params.grantTypes.length > 0
    ? params.grantTypes
    : params.clientType === 'confidential'
      ? ['authorization_code', 'refresh_token', 'client_credentials']
      : ['authorization_code', 'refresh_token'];
  const nowIso = new Date().toISOString();
  const id = newId();

  await db.query(
    `INSERT INTO qke_mcp_oauth_clients
     (id, client_id, client_name, client_type, client_secret_sha256, redirect_uris_json, grant_types_json,
      allowed_scopes_json, registration_source, metadata_url, status, created_by_user_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active', $11, $12, $13)`,
    [
      id,
      clientId,
      params.clientName.trim().slice(0, 120) || 'MCP Client',
      params.clientType,
      rawSecret ? hashSecret(rawSecret) : null,
      JSON.stringify(redirectUris),
      JSON.stringify(grantTypes),
      JSON.stringify(params.allowedScopes),
      params.registrationSource ?? 'admin',
      params.metadataUrl ?? null,
      params.createdByUserId ?? null,
      nowIso,
      nowIso
    ]
  );

  return {
    id,
    client_id: clientId,
    client_secret: rawSecret,
    client_name: params.clientName.trim().slice(0, 120) || 'MCP Client',
    client_type: params.clientType,
    redirect_uris: redirectUris,
    grant_types: grantTypes,
    allowed_scopes: params.allowedScopes,
    registration_source: params.registrationSource ?? 'admin',
    status: 'active' as const,
    created_at: nowIso
  };
}

export async function updateOAuthClient(
  db: McpDb,
  clientIdOrId: string,
  patch: {
    clientName?: string;
    redirectUris?: string[];
    allowedScopes?: McpScope[];
    status?: 'active' | 'disabled' | 'revoked';
  }
): Promise<boolean> {
  const existing = await db.query<Record<string, unknown>>(
    'SELECT * FROM qke_mcp_oauth_clients WHERE id = $1 OR client_id = $1 LIMIT 1',
    [clientIdOrId]
  );
  const row = existing.rows[0];
  if (!row) return false;
  const current = mapClientRow(row);
  if (patch.redirectUris) {
    for (const uri of patch.redirectUris) {
      if (!isValidRedirectUri(uri)) {
        throw Object.assign(new Error(`Invalid redirect_uri: ${uri}`), { status: 400 });
      }
    }
  }
  const nowIso = new Date().toISOString();
  await db.query(
    `UPDATE qke_mcp_oauth_clients
     SET client_name = $1, redirect_uris_json = $2, allowed_scopes_json = $3, status = $4, updated_at = $5
     WHERE id = $6`,
    [
      patch.clientName ? patch.clientName.trim().slice(0, 120) : current.client_name,
      JSON.stringify(patch.redirectUris ?? current.redirect_uris),
      JSON.stringify(patch.allowedScopes ?? current.allowed_scopes),
      patch.status ?? current.status,
      nowIso,
      current.id
    ]
  );
  if (patch.status === 'disabled' || patch.status === 'revoked') {
    await db.query(
      'UPDATE qke_mcp_oauth_tokens SET revoked_at = $1 WHERE client_id = $2 AND revoked_at IS NULL',
      [nowIso, current.client_id]
    );
  }
  return true;
}

export async function rotateOAuthClientSecret(db: McpDb, clientIdOrId: string) {
  const existing = await db.query<Record<string, unknown>>(
    'SELECT * FROM qke_mcp_oauth_clients WHERE id = $1 OR client_id = $1 LIMIT 1',
    [clientIdOrId]
  );
  const row = existing.rows[0];
  if (!row) return null;
  const current = mapClientRow(row);
  if (current.client_type !== 'confidential') {
    throw Object.assign(new Error('Only confidential OAuth clients have a client secret.'), { status: 400 });
  }
  const nextSecret = generatePrefixedToken('midad_cs_', 28);
  await db.query(
    'UPDATE qke_mcp_oauth_clients SET client_secret_sha256 = $1, updated_at = $2 WHERE id = $3',
    [hashSecret(nextSecret), new Date().toISOString(), current.id]
  );
  return { client_id: current.client_id, client_secret: nextSecret };
}

export async function registerDynamicClient(db: McpDb, payload: Record<string, unknown>) {
  if (process.env.QKE_MCP_ENABLE_DCR === 'false') {
    throw Object.assign(new Error('Dynamic Client Registration is disabled by server policy.'), { status: 403 });
  }
  const clientName = typeof payload.client_name === 'string' && payload.client_name.trim()
    ? payload.client_name.trim().slice(0, 120)
    : 'Dynamic MCP Client';
  const redirectUris = Array.isArray(payload.redirect_uris) ? payload.redirect_uris.map(String) : [];

  const supportedAuthMethods = ['none', 'client_secret_post', 'client_secret_basic'] as const;
  const requestedAuthMethod = String(payload.token_endpoint_auth_method ?? 'none').trim();
  if (!(supportedAuthMethods as readonly string[]).includes(requestedAuthMethod)) {
    throw Object.assign(
      new Error(`Unsupported token_endpoint_auth_method: ${requestedAuthMethod}`),
      { status: 400 }
    );
  }
  const authMethod = requestedAuthMethod as (typeof supportedAuthMethods)[number];
  const clientType: 'public' | 'confidential' = authMethod === 'none' ? 'public' : 'confidential';

  const supportedGrantTypes =
    clientType === 'confidential'
      ? ['authorization_code', 'refresh_token', 'client_credentials']
      : ['authorization_code', 'refresh_token'];
  const requestedGrants = Array.isArray(payload.grant_types) && payload.grant_types.length > 0
    ? payload.grant_types.map(String).filter((g) => supportedGrantTypes.includes(g))
    : ['authorization_code', 'refresh_token'];
  if (requestedGrants.length === 0) {
    throw Object.assign(new Error('No supported grant_types supplied for this client_type.'), { status: 400 });
  }
  if (requestedGrants.includes('authorization_code') && redirectUris.length === 0) {
    throw Object.assign(new Error('redirect_uris is required when authorization_code grant is enabled.'), { status: 400 });
  }
  if (Array.isArray(payload.response_types) && payload.response_types.length > 0) {
    const rt = payload.response_types.map(String);
    if (requestedGrants.includes('authorization_code') && !rt.includes('code')) {
      throw Object.assign(new Error('response_types must include "code" for authorization_code.'), { status: 400 });
    }
  }

  let clientUri: string | null = null;
  if (typeof payload.client_uri === 'string' && payload.client_uri.trim()) {
    const raw = payload.client_uri.trim();
    if (!isSafeClientInfoUrl(raw)) {
      throw Object.assign(new Error('client_uri must use https:// or http://localhost.'), { status: 400 });
    }
    clientUri = raw;
  }
  let logoUri: string | null = null;
  if (typeof payload.logo_uri === 'string' && payload.logo_uri.trim()) {
    const raw = payload.logo_uri.trim();
    if (!isSafeClientInfoUrl(raw)) {
      throw Object.assign(new Error('logo_uri must use https:// or http://localhost.'), { status: 400 });
    }
    logoUri = raw;
  }
  const contacts = Array.isArray(payload.contacts)
    ? payload.contacts.map((c) => String(c).trim()).filter(Boolean).slice(0, 5)
    : undefined;
  const softwareId = typeof payload.software_id === 'string' && payload.software_id.trim()
    ? payload.software_id.trim().slice(0, 100)
    : undefined;
  const softwareVersion = typeof payload.software_version === 'string' && payload.software_version.trim()
    ? payload.software_version.trim().slice(0, 40)
    : undefined;

  // Clamp DCR clients to safe non-admin defaults until an admin elevates scopes
  const requested = normalizeScopes(payload.scope, DEFAULT_DCR_SCOPES);
  const allowedDefaults = new Set<McpScope>(DEFAULT_DCR_SCOPES);
  const safeScopes = requested.filter((s) => allowedDefaults.has(s));
  const finalScopes = safeScopes.length > 0 ? safeScopes : DEFAULT_DCR_SCOPES;
  const clampedOut = requested.filter((s) => !finalScopes.includes(s));

  const created = await createOAuthClient(db, {
    clientName,
    clientType,
    redirectUris,
    allowedScopes: finalScopes,
    grantTypes: requestedGrants,
    registrationSource: 'dcr',
    metadataUrl: clientUri
  });

  return {
    client_id: created.client_id,
    ...(created.client_secret ? { client_secret: created.client_secret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: created.client_name,
    redirect_uris: created.redirect_uris,
    grant_types: created.grant_types,
    response_types: requestedGrants.includes('authorization_code') ? ['code'] : [],
    token_endpoint_auth_method: authMethod,
    scope: created.allowed_scopes.join(' '),
    registration_source: 'dcr',
    ...(clientUri ? { client_uri: clientUri } : {}),
    ...(logoUri ? { logo_uri: logoUri } : {}),
    ...(contacts && contacts.length > 0 ? { contacts } : {}),
    ...(softwareId ? { software_id: softwareId } : {}),
    ...(softwareVersion ? { software_version: softwareVersion } : {}),
    ...(clampedOut.length > 0 ? { clamped_scopes: clampedOut } : {})
  };
}

export async function resolveOrFetchClient(db: McpDb, clientId: string): Promise<OAuthClientRecord | null> {
  const existing = await getOAuthClient(db, clientId);
  if (existing) return existing;

  // Support Client ID Metadata Documents (CIMD) when client_id is an HTTPS URL
  if (process.env.QKE_MCP_ENABLE_CIMD !== 'false' && isSafeExternalHttpsUrl(clientId)) {
    try {
      const resp = await fetch(clientId, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
        redirect: 'error'
      });
      if (!resp.ok) return null;
      const doc = (await resp.json()) as Record<string, unknown>;
      if (doc.client_id !== clientId) return null;
      const redirectUris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.map(String).filter(isValidRedirectUri) : [];
      if (redirectUris.length === 0) return null;
      await createOAuthClient(db, {
        clientName: typeof doc.client_name === 'string' ? doc.client_name : new URL(clientId).hostname,
        clientType: 'public',
        redirectUris,
        allowedScopes: DEFAULT_DCR_SCOPES,
        grantTypes: ['authorization_code', 'refresh_token'],
        registrationSource: 'cimd',
        clientIdOverride: clientId,
        metadataUrl: clientId
      });
      return getOAuthClient(db, clientId);
    } catch {
      return null;
    }
  }
  return null;
}

export async function createAuthorizationCode(
  db: McpDb,
  params: {
    clientId: string;
    userId: string;
    redirectUri: string;
    scopes: McpScope[];
    resource?: string | null;
    codeChallenge: string;
    codeChallengeMethod: string;
  }
): Promise<string> {
  if (params.codeChallengeMethod !== 'S256' || !params.codeChallenge || params.codeChallenge.length < 43) {
    throw Object.assign(new Error('PKCE S256 code_challenge is required.'), { status: 400 });
  }
  const code = generatePrefixedToken('midad_ac_', 28);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + AUTH_CODE_TTL_MS).toISOString();
  await db.query(
    `INSERT INTO qke_mcp_oauth_codes
     (code_sha256, client_id, user_id, redirect_uri, scopes_json, resource, code_challenge, code_challenge_method, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'S256', $8, $9)`,
    [
      hashSecret(code),
      params.clientId,
      params.userId,
      params.redirectUri,
      JSON.stringify(params.scopes),
      params.resource ?? null,
      params.codeChallenge,
      expiresAt,
      nowIso
    ]
  );
  return code;
}

async function mintTokenPair(
  db: McpDb,
  params: {
    familyId: string;
    clientId: string;
    userId: string | null;
    scopes: McpScope[];
    resource?: string | null;
    issueRefresh: boolean;
  }
) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const accessToken = generatePrefixedToken('midad_at_', 32);
  const accessId = newId();
  await db.query(
    `INSERT INTO qke_mcp_oauth_tokens
     (id, family_id, token_type, token_sha256, client_id, user_id, scopes_json, resource, expires_at, created_at)
     VALUES ($1, $2, 'access', $3, $4, $5, $6, $7, $8, $9)`,
    [
      accessId,
      params.familyId,
      hashSecret(accessToken),
      params.clientId,
      params.userId,
      JSON.stringify(params.scopes),
      params.resource ?? null,
      new Date(now + ACCESS_TOKEN_TTL_SEC * 1000).toISOString(),
      nowIso
    ]
  );

  let refreshToken: string | undefined;
  let refreshId: string | undefined;
  if (params.issueRefresh) {
    refreshToken = generatePrefixedToken('midad_rt_', 32);
    refreshId = newId();
    await db.query(
      `INSERT INTO qke_mcp_oauth_tokens
       (id, family_id, token_type, token_sha256, client_id, user_id, scopes_json, resource, expires_at, created_at)
       VALUES ($1, $2, 'refresh', $3, $4, $5, $6, $7, $8, $9)`,
      [
        refreshId,
        params.familyId,
        hashSecret(refreshToken),
        params.clientId,
        params.userId,
        JSON.stringify(params.scopes),
        params.resource ?? null,
        new Date(now + REFRESH_TOKEN_TTL_SEC * 1000).toISOString(),
        nowIso
      ]
    );
  }

  return {
    accessId,
    refreshId,
    response: {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SEC,
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
      scope: params.scopes.join(' ')
    }
  };
}

export function extractBasicClientCredentials(request: Request): { clientId?: string; clientSecret?: string } {
  const header = request.headers.get('authorization') ?? '';
  if (!/^Basic\s+/i.test(header)) return {};
  try {
    const decoded = Buffer.from(header.replace(/^Basic\s+/i, '').trim(), 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    if (idx < 0) return {};
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1))
    };
  } catch {
    return {};
  }
}

export async function exchangeAuthorizationCode(
  db: McpDb,
  params: {
    code: string;
    redirectUri: string;
    clientId: string;
    clientSecret?: string;
    codeVerifier: string;
  }
) {
  const client = await getOAuthClient(db, params.clientId);
  if (!client || client.status !== 'active') {
    throw Object.assign(new Error('invalid_client'), { status: 401 });
  }
  if (client.client_type === 'confidential') {
    if (!params.clientSecret || !client.client_secret_sha256) {
      throw Object.assign(new Error('invalid_client'), { status: 401 });
    }
    if (!timingSafeEqualStr(hashSecret(params.clientSecret), client.client_secret_sha256)) {
      throw Object.assign(new Error('invalid_client'), { status: 401 });
    }
  }

  const codeHash = hashSecret(params.code);
  const codeRes = await db.query<Record<string, unknown>>(
    'SELECT * FROM qke_mcp_oauth_codes WHERE code_sha256 = $1 LIMIT 1',
    [codeHash]
  );
  const row = codeRes.rows[0];
  if (!row) throw Object.assign(new Error('invalid_grant'), { status: 400 });

  const nowIso = new Date().toISOString();
  if (row.consumed_at) {
    // Authorization code replay: revoke tokens for this client/user conservatively
    await db.query(
      'UPDATE qke_mcp_oauth_tokens SET revoked_at = $1 WHERE client_id = $2 AND user_id = $3 AND revoked_at IS NULL',
      [nowIso, String(row.client_id), String(row.user_id)]
    );
    throw Object.assign(new Error('invalid_grant'), { status: 400 });
  }
  if (String(row.expires_at) <= nowIso) {
    throw Object.assign(new Error('invalid_grant'), { status: 400 });
  }
  if (String(row.client_id) !== params.clientId || String(row.redirect_uri) !== params.redirectUri) {
    throw Object.assign(new Error('invalid_grant'), { status: 400 });
  }
  if (!verifyPkceS256(params.codeVerifier, String(row.code_challenge))) {
    throw Object.assign(new Error('invalid_grant'), { status: 400 });
  }

  await db.query('UPDATE qke_mcp_oauth_codes SET consumed_at = $1 WHERE code_sha256 = $2', [nowIso, codeHash]);

  const user = await loadUserWithRbac(db, String(row.user_id));
  if (!user) throw Object.assign(new Error('invalid_grant'), { status: 400 });
  const userScopes = new Set(permissionsToScopes(user.permissions));
  const codeScopes = normalizeScopes(parseJsonArray(row.scopes_json), []);
  const clientScopes = new Set(client.allowed_scopes);
  const finalScopes = codeScopes.filter((s) => userScopes.has(s) && clientScopes.has(s));

  const minted = await mintTokenPair(db, {
    familyId: newId(),
    clientId: client.client_id,
    userId: user.id,
    scopes: finalScopes.length > 0 ? finalScopes : ['quran:read'],
    resource: row.resource ? String(row.resource) : null,
    issueRefresh: true
  });
  return minted.response;
}

export async function refreshOAuthToken(
  db: McpDb,
  params: { refreshToken: string; clientId: string; clientSecret?: string }
) {
  const client = await getOAuthClient(db, params.clientId);
  if (!client || client.status !== 'active') {
    throw Object.assign(new Error('invalid_client'), { status: 401 });
  }
  if (client.client_type === 'confidential') {
    if (!params.clientSecret || !client.client_secret_sha256) {
      throw Object.assign(new Error('invalid_client'), { status: 401 });
    }
    if (!timingSafeEqualStr(hashSecret(params.clientSecret), client.client_secret_sha256)) {
      throw Object.assign(new Error('invalid_client'), { status: 401 });
    }
  }

  const tokenHash = hashSecret(params.refreshToken);
  const res = await db.query<Record<string, unknown>>(
    "SELECT * FROM qke_mcp_oauth_tokens WHERE token_sha256 = $1 AND token_type = 'refresh' LIMIT 1",
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row || String(row.client_id) !== client.client_id) {
    throw Object.assign(new Error('invalid_grant'), { status: 400 });
  }

  const nowIso = new Date().toISOString();
  if (row.revoked_at || row.replaced_by_token_id) {
    // Refresh token reuse detected: revoke entire family!
    await db.query(
      'UPDATE qke_mcp_oauth_tokens SET revoked_at = $1 WHERE family_id = $2 AND revoked_at IS NULL',
      [nowIso, String(row.family_id)]
    );
    throw Object.assign(new Error('invalid_grant'), { status: 400 });
  }
  if (String(row.expires_at) <= nowIso) {
    throw Object.assign(new Error('invalid_grant'), { status: 400 });
  }

  const user = row.user_id ? await loadUserWithRbac(db, String(row.user_id)) : null;
  if (row.user_id && !user) throw Object.assign(new Error('invalid_grant'), { status: 400 });

  const scopes = normalizeScopes(parseJsonArray(row.scopes_json), []);
  const minted = await mintTokenPair(db, {
    familyId: String(row.family_id),
    clientId: client.client_id,
    userId: row.user_id ? String(row.user_id) : null,
    scopes,
    resource: row.resource ? String(row.resource) : null,
    issueRefresh: true
  });

  await db.query(
    'UPDATE qke_mcp_oauth_tokens SET revoked_at = $1, replaced_by_token_id = $2 WHERE id = $3',
    [nowIso, minted.refreshId ?? minted.accessId, String(row.id)]
  );
  return minted.response;
}

export async function issueClientCredentialsToken(
  db: McpDb,
  params: { clientId: string; clientSecret: string; requestedScope?: string }
) {
  const client = await getOAuthClient(db, params.clientId);
  if (!client || client.status !== 'active' || client.client_type !== 'confidential' || !client.client_secret_sha256) {
    throw Object.assign(new Error('invalid_client'), { status: 401 });
  }
  if (!client.grant_types.includes('client_credentials')) {
    throw Object.assign(new Error('unauthorized_client'), { status: 403 });
  }
  if (!timingSafeEqualStr(hashSecret(params.clientSecret), client.client_secret_sha256)) {
    throw Object.assign(new Error('invalid_client'), { status: 401 });
  }
  const requested = params.requestedScope ? normalizeScopes(params.requestedScope, client.allowed_scopes) : client.allowed_scopes;
  const allowed = new Set(client.allowed_scopes);
  const scopes = requested.filter((s) => allowed.has(s));
  const minted = await mintTokenPair(db, {
    familyId: newId(),
    clientId: client.client_id,
    userId: null,
    scopes: scopes.length > 0 ? scopes : ['quran:read'],
    issueRefresh: false
  });
  return minted.response;
}

export async function revokeOAuthToken(db: McpDb, token: string): Promise<void> {
  if (!token) return;
  const tokenHash = hashSecret(token);
  const res = await db.query<{ family_id: string }>(
    'SELECT family_id FROM qke_mcp_oauth_tokens WHERE token_sha256 = $1 LIMIT 1',
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) return;
  await db.query(
    'UPDATE qke_mcp_oauth_tokens SET revoked_at = $1 WHERE family_id = $2 AND revoked_at IS NULL',
    [new Date().toISOString(), row.family_id]
  );
}

export async function introspectOAuthToken(db: McpDb, token: string) {
  if (!token) return { active: false };
  const tokenHash = hashSecret(token);
  const res = await db.query<Record<string, unknown>>(
    'SELECT * FROM qke_mcp_oauth_tokens WHERE token_sha256 = $1 LIMIT 1',
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row || row.revoked_at || String(row.expires_at) <= new Date().toISOString()) {
    return { active: false };
  }
  const scopes = parseJsonArray(row.scopes_json);
  return {
    active: true,
    client_id: String(row.client_id),
    sub: row.user_id ? String(row.user_id) : `client:${String(row.client_id)}`,
    scope: scopes.join(' '),
    token_type: String(row.token_type),
    exp: Math.floor(new Date(String(row.expires_at)).getTime() / 1000)
  };
}

export interface ConsentSecurityWarning {
  code:
    | 'elevated_scopes'
    | 'unverified_dcr'
    | 'external_cimd'
    | 'non_https_redirect'
    | 'custom_scheme_redirect'
    | 'scope_clamped';
  severity: 'high' | 'medium' | 'info';
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
}

export interface ConsentScopeOption {
  scope: McpScope;
  labelEn: string;
  labelAr: string;
  elevated: boolean;
  checkedByDefault: boolean;
}

export interface ConsentAnalysis {
  redirectHost: string;
  redirectProtocol: string;
  availableScopes: ConsentScopeOption[];
  clampedScopes: McpScope[];
  warnings: ConsentSecurityWarning[];
}

export function analyzeOAuthConsentRequest(params: {
  client: OAuthClientRecord;
  userPermissions: string[];
  requestedScopeString: string;
  redirectUri: string;
}): ConsentAnalysis {
  const userScopes = new Set(permissionsToScopes(params.userPermissions));
  const clientScopes = new Set(params.client.allowed_scopes);

  const rawRequestedTokens = params.requestedScopeString
    ? params.requestedScopeString
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [...params.client.allowed_scopes];

  const validRequested = normalizeScopes(
    rawRequestedTokens.length > 0 ? rawRequestedTokens : params.client.allowed_scopes,
    params.client.allowed_scopes
  );

  const permitted = validRequested.filter((s) => userScopes.has(s) && clientScopes.has(s));
  const clampedScopes = validRequested.filter((s) => !permitted.includes(s));

  const effective = permitted.length > 0 ? permitted : (['quran:read'] as McpScope[]);
  const sorted = [...effective].sort((a, b) => {
    const aElev = SCOPE_INFO[a].admin ? 1 : 0;
    const bElev = SCOPE_INFO[b].admin ? 1 : 0;
    return aElev - bElev;
  });

  const availableScopes: ConsentScopeOption[] = sorted.map((scope) => {
    const info = SCOPE_INFO[scope];
    return {
      scope,
      labelEn: info.labelEn,
      labelAr: info.labelAr,
      elevated: Boolean(info.admin),
      checkedByDefault: true
    };
  });

  let redirectHost = params.redirectUri;
  let redirectProtocol = 'https:';
  try {
    const parsed = new URL(params.redirectUri);
    redirectProtocol = parsed.protocol;
    redirectHost = parsed.host || parsed.protocol.replace(/:$/, '');
  } catch {
    // preserve raw
  }

  const warnings: ConsentSecurityWarning[] = [];
  const elevatedList = availableScopes.filter((s) => s.elevated).map((s) => s.scope);
  if (elevatedList.length > 0) {
    warnings.push({
      code: 'elevated_scopes',
      severity: 'high',
      titleEn: 'Privileged Administrative Scopes Requested',
      titleAr: 'طلب صلاحيات إدارية مرتفعة الخطورة',
      descriptionEn: `This application will be able to perform sensitive administrative or write operations (${elevatedList.join(', ')}). Uncheck any scope you do not wish to grant.`,
      descriptionAr: `سيتمكن هذا التطبيق من تنفيذ عمليات إدارية أو تعديلات حساسة (${elevatedList.join(', ')}). يمكنك إلغاء تحديد أي نطاق لا ترغب بمنحه.`
    });
  }

  if (params.client.registration_source === 'dcr') {
    warnings.push({
      code: 'unverified_dcr',
      severity: 'medium',
      titleEn: 'Dynamically Registered Client (Unverified)',
      titleAr: 'عميل مسجل تلقائياً (غير موثق من المشرف)',
      descriptionEn: `Registered dynamically via RFC 7591 without prior administrator review. Confirm you initiated this connection from "${params.client.client_name}".`,
      descriptionAr: `تم تسجيل هذا التطبيق تلقائياً عبر التسجيل الديناميكي (RFC 7591) دون مراجعة مسبقة. تأكد من أنك بدأت الاتصال بنفسك.`
    });
  } else if (params.client.registration_source === 'cimd') {
    warnings.push({
      code: 'external_cimd',
      severity: 'medium',
      titleEn: 'External Metadata Document Client (CIMD)',
      titleAr: 'تطبيق معرّف عبر وثيقة خارجية (CIMD)',
      descriptionEn: `Client identity was loaded from external HTTPS metadata (${params.client.metadata_url ?? params.client.client_id}).`,
      descriptionAr: `تم جلب هوية التطبيق من وثيقة بيانات تعريف خارجية (${params.client.metadata_url ?? params.client.client_id}).`
    });
  }

  if (redirectProtocol === 'http:') {
    warnings.push({
      code: 'non_https_redirect',
      severity: 'info',
      titleEn: 'Localhost HTTP Redirect',
      titleAr: 'إعادة توجيه محلية عبر HTTP',
      descriptionEn: `The authorization code will be returned over local unencrypted HTTP to ${redirectHost}.`,
      descriptionAr: `سيتم إرجاع رمز التفويض محلياً عبر بروتوكول HTTP غير المشفّر إلى ${redirectHost}.`
    });
  } else if (redirectProtocol !== 'https:') {
    warnings.push({
      code: 'custom_scheme_redirect',
      severity: 'medium',
      titleEn: 'Desktop Custom URI Scheme Redirect',
      titleAr: 'إعادة توجيه إلى تطبيق سطح مكتب مخصص',
      descriptionEn: `The authorization code will invoke local URI scheme "${redirectProtocol}//". Ensure the expected desktop app handles it.`,
      descriptionAr: `سيتم تسليم رمز التفويض عبر مخطط رابط مخصص "${redirectProtocol}//". تأكد من التطبيق المثبّت على جهازك.`
    });
  }

  if (clampedScopes.length > 0) {
    warnings.push({
      code: 'scope_clamped',
      severity: 'info',
      titleEn: 'Some Requested Scopes Were Automatically Restricted',
      titleAr: 'تم تقييد بعض النطاقات المطلوبة تلقائياً',
      descriptionEn: `The following requested scopes exceed client or account policy and are excluded: ${clampedScopes.join(', ')}.`,
      descriptionAr: `تم استبعاد النطاقات التالية لتجاوزها سياسة العميل أو صلاحيات الحساب: ${clampedScopes.join(', ')}.`
    });
  }

  return {
    redirectHost,
    redirectProtocol,
    availableScopes,
    clampedScopes,
    warnings
  };
}

export function renderOAuthConsentHtml(params: {
  locale: 'ar' | 'en';
  clientName: string;
  clientId?: string;
  registrationSource?: 'admin' | 'dcr' | 'cimd';
  redirectHost: string;
  userEmail: string;
  scopes: McpScope[];
  warnings?: ConsentSecurityWarning[];
  csrfToken: string;
  hiddenFields: Record<string, string>;
}): string {
  const ar = params.locale === 'ar';
  const dir = ar ? 'rtl' : 'ltr';
  const hiddenInputs = Object.entries(params.hiddenFields)
    .filter(() => true)
    .map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}" />`)
    .join('\n');
  const scopeItems = params.scopes.map((scope) => {
    const info = SCOPE_INFO[scope];
    const elevated = Boolean(info.admin);
    return `<label class="scope ${elevated ? 'scope-elevated' : ''}">
      <input type="checkbox" name="scopes" value="${escapeHtml(scope)}" checked />
      <span class="scope-copy"><strong>${escapeHtml(scope)}</strong><span>${escapeHtml(ar ? info.labelAr : info.labelEn)}</span></span>
      ${elevated ? `<span class="pill danger">${escapeHtml(ar ? 'صلاحية حساسة' : 'Privileged')}</span>` : ''}
    </label>`;
  }).join('\n');
  const warnings = (params.warnings ?? []).map((warning) => {
    const high = warning.severity === 'high';
    return `<section class="warning ${high ? 'warning-high' : ''}" role="alert">
      <strong>${escapeHtml(ar ? warning.titleAr : warning.titleEn)}</strong>
      <p>${escapeHtml(ar ? warning.descriptionAr : warning.descriptionEn)}</p>
    </section>`;
  }).join('\n');
  const sourceLabel = params.registrationSource === 'dcr' ? 'DCR' : params.registrationSource === 'cimd' ? 'CIMD' : (ar ? 'مسجل مسبقاً' : 'Pre-registered');
  const appInitial = [...params.clientName.trim()][0]?.toLocaleUpperCase() || 'M';

  return `<!doctype html>
<html lang="${ar ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>${escapeHtml(ar ? 'مراجعة صلاحيات الاتصال — مِداد' : 'Review connection access — Midad')}</title>
  <style>
    :root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--surface:#f8fafc;--line:#e2e8f0;--text:#172033;--muted:#5c6678;--accent:#16765b;--accent-soft:#e8f5ef;--danger:#a52b36;--danger-soft:#fff0f0;--warning:#8a5700;--warning-soft:#fff8e8;--shadow:0 18px 55px rgba(15,23,42,.08)}
    @media(prefers-color-scheme:dark){:root{--bg:#0b1220;--card:#111c2e;--surface:#17243a;--line:#29384e;--text:#f0f4fa;--muted:#a9b5c7;--accent:#65c7a2;--accent-soft:#17382f;--danger:#ff9a9f;--danger-soft:#3b2028;--warning:#ffd27a;--warning-soft:#382e1d;--shadow:0 18px 55px rgba(0,0,0,.24)}}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;padding:28px 16px;display:grid;place-items:center;background:radial-gradient(ellipse at 50% -20%,rgba(22,118,91,.10),transparent 55%),var(--bg);color:var(--text);font:14px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif}
    .shell{width:min(100%,620px)}.brand{display:flex;align-items:center;justify-content:center;gap:9px;margin-bottom:18px;color:var(--muted);font-size:12px;font-weight:650;letter-spacing:.08em}.brand-mark{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--accent);color:white;font-size:14px;font-weight:800;letter-spacing:0}
    .card{overflow:hidden;border:1px solid var(--line);border-radius:20px;background:var(--card);box-shadow:var(--shadow)}.hero{padding:26px 28px 22px;border-bottom:1px solid var(--line)}.eyebrow{display:flex;align-items:center;gap:7px;color:var(--accent);font-size:11px;font-weight:750;letter-spacing:.08em;text-transform:uppercase}.eyebrow svg{width:16px;height:16px}.app-row{display:flex;align-items:center;gap:14px;margin-top:17px}.app-icon{display:grid;place-items:center;flex:0 0 48px;height:48px;border:1px solid var(--line);border-radius:14px;background:var(--surface);font-size:20px;font-weight:750}.hero h1{margin:0;font-size:22px;line-height:1.25;letter-spacing:-.025em}.hero p{margin:7px 0 0;color:var(--muted);font-size:13px}
    .content{padding:22px 28px 26px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:20px}.meta-item{min-width:0;padding:11px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.meta-label{display:block;margin-bottom:4px;color:var(--muted);font-size:11px;font-weight:650}.meta-value{display:block;overflow-wrap:anywhere;font-size:12px;font-weight:600}.mono{font-family:ui-monospace,SFMono-Regular,monospace;direction:ltr;text-align:start}
    .warning{margin:0 0 10px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--warning-soft);color:var(--warning)}.warning-high{border-color:color-mix(in srgb,var(--danger) 38%,var(--line));background:var(--danger-soft);color:var(--danger)}.warning strong{display:block;font-size:12px}.warning p{margin:4px 0 0;font-size:12px;line-height:1.5}
    .section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:20px 0 9px}.section-head strong{font-size:13px}.section-head span{color:var(--muted);font-size:11px}.scope-list{display:grid;gap:8px}.scope{display:flex;align-items:flex-start;gap:11px;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--card);cursor:pointer}.scope:hover{background:var(--surface)}.scope input{width:17px;height:17px;flex:0 0 17px;margin:2px 0 0;accent-color:var(--accent)}.scope-copy{display:grid;flex:1;min-width:0;gap:3px}.scope-copy strong{font:650 11px ui-monospace,SFMono-Regular,monospace;overflow-wrap:anywhere;direction:ltr;text-align:start;color:var(--accent)}.scope-copy span{color:var(--muted);font-size:12px}.pill{align-self:flex-start;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:750;white-space:nowrap}.pill.danger{background:var(--danger-soft);color:var(--danger)}
    .actions{display:flex;gap:10px;margin-top:22px}.actions button{min-height:46px;flex:1;border:1px solid transparent;border-radius:12px;font:700 13px system-ui;cursor:pointer;transition:transform .12s,filter .12s}.actions button:hover{filter:brightness(.97);transform:translateY(-1px)}.approve{background:var(--accent);color:white}.deny{border-color:var(--line)!important;background:var(--surface);color:var(--text)}.fine-print{margin:14px 0 0;color:var(--muted);font-size:11px;text-align:center}.footer{margin-top:14px;color:var(--muted);font-size:11px;text-align:center}
    @media(max-width:520px){body{padding:14px 10px}.hero,.content{padding:20px 17px}.hero h1{font-size:19px}.meta{grid-template-columns:1fr}.actions{flex-direction:column-reverse}.actions button{flex:auto}}
  </style>
</head>
<body>
  <main class="shell">
    <div class="brand"><span class="brand-mark">م</span><span>MIDAD · SECURE CONNECTION</span></div>
    <article class="card">
      <header class="hero">
        <div class="eyebrow">${escapeHtml(ar ? 'موافقة OAuth 2.1 · PKCE S256' : 'OAuth 2.1 consent · PKCE S256')}</div>
        <div class="app-row"><div class="app-icon" aria-hidden="true">${escapeHtml(appInitial)}</div><div><h1>${escapeHtml(ar ? 'هل تسمح لهذا التطبيق بالاتصال؟' : 'Allow this application to connect?')}</h1><p>${escapeHtml(params.clientName)}</p></div></div>
        <p>${escapeHtml(ar ? 'راجع هوية التطبيق والنطاقات قبل منح أي صلاحية. يمكنك تقليل الصلاحيات أو رفض الطلب.' : 'Review the application identity and requested capabilities before granting access. You can narrow permissions or deny the request.')}</p>
      </header>
      <div class="content">
        <div class="meta">
          <div class="meta-item"><span class="meta-label">${escapeHtml(ar ? 'الحساب الحالي' : 'Signed-in account')}</span><span class="meta-value">${escapeHtml(params.userEmail)}</span></div>
          <div class="meta-item"><span class="meta-label">${escapeHtml(ar ? 'وجهة إعادة التوجيه' : 'Redirect destination')}</span><span class="meta-value mono">${escapeHtml(params.redirectHost)}</span></div>
          <div class="meta-item"><span class="meta-label">${escapeHtml(ar ? 'معرّف العميل' : 'Client ID')}</span><span class="meta-value mono">${escapeHtml(params.clientId ?? '')}</span></div>
          <div class="meta-item"><span class="meta-label">${escapeHtml(ar ? 'مصدر التسجيل' : 'Registration source')}</span><span class="meta-value">${escapeHtml(sourceLabel)}</span></div>
        </div>
        ${warnings}
        <form method="POST" action="/oauth/authorize">
          <input type="hidden" name="csrf_token" value="${escapeHtml(params.csrfToken)}" />
          ${hiddenInputs}
          <input type="hidden" name="scope_selection_submitted" value="1" />
          <div class="section-head"><strong>${escapeHtml(ar ? 'الصلاحيات المطلوبة' : 'Requested permissions')}</strong><span>${escapeHtml(ar ? `${params.scopes.length} نطاق متاح` : `${params.scopes.length} scopes available`)}</span></div>
          <div class="scope-list">${scopeItems || `<p>${escapeHtml(ar ? 'لا توجد صلاحيات متاحة لهذا الطلب.' : 'No permissions are available for this request.')}</p>`}</div>
          <div class="actions">
            <button class="deny" type="submit" name="decision" value="deny">${escapeHtml(ar ? 'رفض الاتصال' : 'Deny access')}</button>
            <button class="approve" type="submit" name="decision" value="allow">${escapeHtml(ar ? 'موافقة ومنح المحدد فقط' : 'Authorize selected scopes')}</button>
          </div>
          <p class="fine-print">${escapeHtml(ar ? 'لن يتم منح أي نطاق لم تحدده. يمكنك إلغاء صلاحية التطبيق لاحقاً من إعدادات الحساب.' : 'Only the scopes you select will be granted. You can revoke this application later from account settings.')}</p>
        </form>
      </div>
    </article>
    <div class="footer">${escapeHtml(ar ? 'اتصال مشفر · لا تشارك رموز التفويض مع أي جهة.' : 'Secure authorization · Never share authorization codes or tokens.')}</div>
  </main>
</body>
</html>`;
}
