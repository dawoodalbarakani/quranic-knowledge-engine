import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ALL_MCP_TOOLS,
  analyzeOAuthConsentRequest,
  authenticateMcpRequest,
  buildDownloadablePluginBundle,
  computePkceS256,
  createApiKey,
  createAuthorizationCode,
  createOAuthClient,
  createStandaloneDb,
  exchangeAuthorizationCode,
  getAuthorizationServerMetadata,
  getOAuthClient,
  getProtectedResourceMetadata,
  handleJsonRpcMessage,
  handleMcpHttpRequest,
  handleOAuthIntrospectRequest,
  hashPassword,
  introspectOAuthToken,
  issueClientCredentialsToken,
  queryAuditLogs,
  refreshOAuthToken,
  registerDynamicClient,
  revokeOAuthToken,
  updateToolPolicy
} from '../apps/mcp/dist/index.js';

function createTempMcpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-mcp-test-'));
  const dbPath = path.join(dir, 'test.sqlite');
  process.env.DATABASE_DRIVER = 'sqlite';
  process.env.SQLITE_PATH = dbPath;

  const sqlite = process.getBuiltinModule('node:sqlite');
  const raw = new sqlite.DatabaseSync(dbPath);
  raw.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE qke_roles (id TEXT PRIMARY KEY, role_key TEXT NOT NULL UNIQUE, description TEXT);
    CREATE TABLE qke_permissions (id TEXT PRIMARY KEY, permission_key TEXT NOT NULL UNIQUE, description TEXT);
    CREATE TABLE qke_role_permissions (role_id TEXT NOT NULL, permission_id TEXT NOT NULL, PRIMARY KEY(role_id, permission_id));
    CREATE TABLE qke_users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', last_login_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE qke_user_roles (user_id TEXT NOT NULL, role_id TEXT NOT NULL, PRIMARY KEY(user_id, role_id));
    CREATE TABLE qke_auth_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_sha256 TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, revoked_at TEXT, last_seen_at TEXT, user_agent TEXT, ip_address TEXT, created_at TEXT NOT NULL);
    CREATE TABLE import_batches (id TEXT PRIMARY KEY, source_id TEXT, source_filename TEXT, source_sha256 TEXT, importer_version TEXT, status TEXT NOT NULL, report TEXT NOT NULL DEFAULT '{}', created_at TEXT, completed_at TEXT);
    CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL);
    CREATE TABLE qke_search_verse_documents (import_batch_id TEXT NOT NULL, source_record_key TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL, normalized_text TEXT NOT NULL, PRIMARY KEY(import_batch_id, source_record_key));
    CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, import_batch_id TEXT, source_record_key TEXT, verse_id TEXT, position INTEGER NOT NULL, source_text TEXT NOT NULL, canonical_occurrence_key TEXT);
    CREATE TABLE qke_search_word_documents (import_batch_id TEXT NOT NULL, source_record_key TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, word_position INTEGER NOT NULL, text_original TEXT NOT NULL, normalized_text TEXT NOT NULL, PRIMARY KEY(import_batch_id, source_record_key));
    CREATE TABLE roots (id TEXT PRIMARY KEY, root_text TEXT NOT NULL UNIQUE);
    CREATE TABLE lemmas (id TEXT PRIMARY KEY, lemma_text TEXT NOT NULL UNIQUE);
    CREATE TABLE sources (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_url TEXT, license_identifier TEXT, license_url TEXT, created_at TEXT NOT NULL);
    CREATE TABLE qke_morphology_source_datasets (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, dataset_key TEXT NOT NULL UNIQUE, dataset_version TEXT NOT NULL, license_status TEXT NOT NULL DEFAULT 'pending', commercial_use_allowed INTEGER NOT NULL DEFAULT 0, redistribution_allowed INTEGER NOT NULL DEFAULT 0, license_reviewed_at TEXT, license_reviewed_by TEXT, license_reviewed_by_user_id TEXT, license_review_note TEXT, license_review_rationale TEXT, terms_url TEXT, terms_snapshot TEXT, file_sha256 TEXT, metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
    CREATE TABLE qke_morphology_license_events (id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, previous_status TEXT, new_status TEXT NOT NULL, commercial_use_allowed INTEGER NOT NULL, redistribution_allowed INTEGER NOT NULL, terms_url TEXT NOT NULL, terms_snapshot TEXT NOT NULL, reviewer_user_id TEXT, reviewer_label TEXT NOT NULL, rationale TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE word_analyses (id TEXT PRIMARY KEY, word_occurrence_id TEXT NOT NULL, lemma_id TEXT, root_id TEXT, part_of_speech TEXT, features TEXT, review_status TEXT NOT NULL DEFAULT 'unreviewed', source_claim_id TEXT, source_dataset_id TEXT, source_record_key TEXT, source_analysis_key TEXT, source_version TEXT, confidence REAL, analysis_payload_sha256 TEXT, reviewed_at TEXT, reviewed_by TEXT, review_rationale TEXT);
    CREATE TABLE qke_morphology_review_events (id TEXT PRIMARY KEY, analysis_id TEXT NOT NULL, previous_status TEXT, new_status TEXT NOT NULL, reviewer_user_id TEXT, reviewer_label TEXT NOT NULL, rationale TEXT NOT NULL, source_reference_id TEXT, created_at TEXT NOT NULL);
    CREATE TABLE qke_pattern_collections (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title_ar TEXT NOT NULL, title_en TEXT, description TEXT, collection_kind TEXT NOT NULL, matching_strategy TEXT NOT NULL DEFAULT 'manual', pattern_original TEXT NOT NULL, pattern_normalized TEXT, token_count INTEGER, generation_method TEXT NOT NULL DEFAULT 'manual', generation_version TEXT, review_status TEXT NOT NULL DEFAULT 'draft', metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT, updated_at TEXT);
    CREATE TABLE qke_pattern_collection_verses (collection_id TEXT NOT NULL, import_batch_id TEXT NOT NULL, source_record_key TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, match_excerpt TEXT, match_metadata TEXT NOT NULL DEFAULT '{}', position INTEGER NOT NULL, PRIMARY KEY(collection_id, position));
    CREATE TABLE qke_reading_bookmarks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, note TEXT, created_at TEXT NOT NULL, UNIQUE(user_id, surah_number, ayah_number));
  `);

  raw.prepare('INSERT INTO qke_roles VALUES (?, ?, ?)').run('r-admin', 'qke_administrator', 'Admin');
  const perms = [
    ['p1', 'qke.morphology.review.read'],
    ['p2', 'qke.morphology.review.decide'],
    ['p3', 'qke.morphology.license.review'],
    ['p4', 'qke.quran.import'],
    ['p5', 'qke.users.manage'],
    ['p6', 'qke.mcp.manage'],
    ['p7', 'qke.audit.read']
  ];
  for (const [id, key] of perms) {
    raw.prepare('INSERT INTO qke_permissions VALUES (?, ?, ?)').run(id, key, key);
    raw.prepare('INSERT INTO qke_role_permissions VALUES (?, ?)').run('r-admin', id);
  }
  raw.close();

  const db = createStandaloneDb();
  return { db, dir };
}

test('MCP supports API keys, Bearer PATs, scope enforcement, tool disabling, confirmations, and audit redaction', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'admin-1';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'admin@example.com', 'Admin User', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [adminId, 'r-admin']);

  // Seed 1 sample batch + verse
  await db.query(
    "INSERT INTO import_batches (id, status, completed_at) VALUES ('b1', 'imported', $1)",
    [new Date().toISOString()]
  );
  await db.query(
    "INSERT INTO qke_search_verse_documents VALUES ('b1', '1:1', 1, 1, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 'بسم الله الرحمن الرحيم')"
  );
  // Canonical PostgreSQL schema stores verse text in the search projection, not quran_verses.
  await db.query("INSERT INTO quran_verses (id, surah_number, ayah_number) VALUES ('v1', 1, 1)");
  await db.query(
    "INSERT INTO quran_word_occurrences (id, import_batch_id, source_record_key, verse_id, position, source_text) VALUES ('w1', 'b1', '1:1', 'v1', 2, 'ٱللَّهِ')"
  );
  await db.query(
    "INSERT INTO qke_pattern_collections (id, slug, title_ar, collection_kind, matching_strategy, pattern_original, review_status) VALUES ('c1', 'pattern-bismillah', 'بسم الله', 'verse_opening', 'prefix', 'بسم الله', 'published')"
  );
  await db.query(
    "INSERT INTO qke_pattern_collection_verses (collection_id, import_batch_id, source_record_key, surah_number, ayah_number, match_excerpt, position) VALUES ('c1', 'b1', '1:1', 1, 1, 'بسم الله', 1)"
  );

  // Unauthenticated /mcp returns 401 with WWW-Authenticate resource_metadata
  const unauthRes = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
    })
  );
  assert.equal(unauthRes.status, 401);
  assert.match(unauthRes.headers.get('www-authenticate') ?? '', /resource_metadata=/);

  // Create API key (read-only) and Bearer PAT (full admin)
  const readKey = await createApiKey(db, {
    label: 'Readonly Agent',
    ownerUserId: adminId,
    createdByUserId: adminId,
    tokenKind: 'api_key',
    scopes: ['quran:read', 'search:read']
  });
  const adminPat = await createApiKey(db, {
    label: 'Full Admin Agent',
    ownerUserId: adminId,
    createdByUserId: adminId,
    tokenKind: 'bearer_pat',
    scopes: ['quran:read', 'search:read', 'collections:read', 'collections:write', 'collections:admin', 'users:manage', 'mcp:admin', 'audit:read']
  });

  // API key via X-API-Key can read Quran but NOT call mcp_status
  const roPrincipal = await authenticateMcpRequest(
    db,
    new Request('https://midad.example/mcp', { headers: { 'X-API-Key': readKey.secret } })
  );
  assert.ok(roPrincipal);
  assert.equal(roPrincipal.authMethod, 'api_key');

  const deniedCall = await handleJsonRpcMessage(
    db,
    roPrincipal,
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'mcp_status', arguments: {} } },
    'https://midad.example'
  );
  assert.equal(deniedCall.response?.result?.isError, true);

  // Bearer PAT can call Streamable HTTP initialize + tools/call
  const initRes = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminPat.secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
    })
  );
  assert.equal(initRes.status, 200);
  assert.ok(initRes.headers.get('mcp-session-id'));

  const adminPrincipal = await authenticateMcpRequest(
    db,
    new Request('https://midad.example/mcp', { headers: { Authorization: `Bearer ${adminPat.secret}` } })
  );
  assert.ok(adminPrincipal);

  // Regression: collection lookup accepts both UUID-like IDs and slugs on PostgreSQL.
  const collectionBySlug = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 30, method: 'tools/call', params: { name: 'collections_get', arguments: { id: 'pattern-bismillah' } } },
    'https://midad.example'
  );
  assert.equal(collectionBySlug.response?.result?.isError, undefined);
  assert.equal(collectionBySlug.response?.result?.structuredContent?.collection?.slug, 'pattern-bismillah');
  assert.equal(collectionBySlug.response?.result?.structuredContent?.verses?.length, 1);

  const collectionById = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'collections_get', arguments: { id: 'c1' } } },
    'https://midad.example'
  );
  assert.equal(collectionById.response?.result?.isError, undefined);
  assert.equal(collectionById.response?.result?.structuredContent?.collection?.id, 'c1');

  // Regression: morphology lookup gets verse text from the search projection,
  // matching the canonical PostgreSQL schema where quran_verses has no text_original column.
  const morphology = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'quran_get_word_analysis', arguments: { surah: 1, ayah: 1, position: 2 } } },
    'https://midad.example'
  );
  assert.equal(morphology.response?.result?.isError, undefined);
  assert.equal(morphology.response?.result?.structuredContent?.found, true);
  assert.equal(morphology.response?.result?.structuredContent?.word?.verse_text, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ');
  assert.deepEqual(morphology.response?.result?.structuredContent?.analyses, []);

  // Verify disabling a tool blocks it
  await updateToolPolicy(db, 'quran_list_surahs', { enabled: false }, adminId);
  const disabledCall = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'quran_list_surahs', arguments: {} } },
    'https://midad.example'
  );
  assert.equal(disabledCall.response?.result?.isError, true);
  await updateToolPolicy(db, 'quran_list_surahs', { enabled: true }, adminId);

  // Verify two-step confirmation for users_create AND no plaintext password stored in confirmation args
  const rawPass = 'SuperSecretUserPass99!';
  const dryCall = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'users_create',
        arguments: { email: 'new@example.com', displayName: 'New Reviewer', password: rawPass, roleKey: 'qke_reviewer' }
      }
    },
    'https://midad.example'
  );
  const structured = dryCall.response?.result?.structuredContent;
  assert.equal(structured?.confirmationRequired, true);
  assert.ok(structured?.confirmationToken);

  const storedRow = await db.query('SELECT args_json FROM qke_mcp_confirmations WHERE id = $1', [structured.confirmationId]);
  assert.ok(!String(storedRow.rows[0]?.args_json ?? '').includes(rawPass));
  assert.ok(String(storedRow.rows[0]?.args_json ?? '').includes('scrypt$'));

  const execCall = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'users_create',
        arguments: {
          email: 'new@example.com',
          displayName: 'New Reviewer',
          password: rawPass,
          roleKey: 'qke_reviewer',
          confirmationToken: structured.confirmationToken
        }
      }
    },
    'https://midad.example'
  );
  assert.equal(execCall.response?.result?.isError, undefined);
  assert.equal(execCall.response?.result?.structuredContent?.email, 'new@example.com');

  // Audit logs redact password
  const audit = await queryAuditLogs(db, { toolName: 'users_create', limit: 10 });
  assert.ok(audit.total >= 2);
  for (const log of audit.logs) {
    assert.ok(!JSON.stringify(log.input_summary).includes(rawPass));
  }

  // Midad exposes no ChatGPT App UI resources or output templates.
  const resources = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 6, method: 'resources/list' },
    'https://midad.example'
  );
  assert.ok(!(resources.response?.result?.resources ?? []).some((resource) => String(resource.uri).startsWith('ui://midad/')));
  const removedUi = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 7, method: 'resources/read', params: { uri: 'ui://midad/quran-reader' } },
    'https://midad.example'
  );
  assert.equal(removedUi.response?.error?.code, -32002);
  const toolList = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 8, method: 'tools/list' },
    'https://midad.example'
  );
  assert.ok((toolList.response?.result?.tools ?? []).every((tool) => !tool._meta?.['openai/outputTemplate']));

  const bundle = buildDownloadablePluginBundle('https://midad.example');
  assert.equal(bundle.skills.length, 5);
  assert.ok(ALL_MCP_TOOLS.length >= 36);
});

test('OAuth 2.1 full lifecycle: metadata, DCR, PKCE S256, refresh rotation, reuse detection, client_credentials, revoke', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'admin-oauth';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'oauth@example.com', 'OAuth Admin', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [adminId, 'r-admin']);

  // Discovery metadata
  const prm = getProtectedResourceMetadata('https://midad.example');
  assert.equal(prm.resource, 'https://midad.example/mcp');
  const asm = getAuthorizationServerMetadata('https://midad.example');
  assert.deepEqual(asm.code_challenge_methods_supported, ['S256']);

  // Dynamic Client Registration clamps scopes safely
  const dcr = await registerDynamicClient(db, {
    client_name: 'ChatGPT Test',
    redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
    token_endpoint_auth_method: 'none',
    scope: 'quran:read mcp:admin'
  });
  assert.ok(dcr.client_id);
  assert.ok(!dcr.scope.includes('mcp:admin'));

  // PKCE S256 authorization code exchange
  const verifier = crypto.randomBytes(40).toString('base64url');
  const challenge = computePkceS256(verifier);
  const code = await createAuthorizationCode(db, {
    clientId: dcr.client_id,
    userId: adminId,
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    scopes: ['quran:read'],
    codeChallenge: challenge,
    codeChallengeMethod: 'S256'
  });

  const tok = await exchangeAuthorizationCode(db, {
    code,
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    clientId: dcr.client_id,
    codeVerifier: verifier
  });
  assert.ok(tok.access_token.startsWith('midad_at_'));
  assert.ok(tok.refresh_token.startsWith('midad_rt_'));

  // Introspect active
  const activeInfo = await introspectOAuthToken(db, tok.access_token);
  assert.equal(activeInfo.active, true);

  // Rotate refresh token
  const rotated = await refreshOAuthToken(db, {
    refreshToken: tok.refresh_token,
    clientId: dcr.client_id
  });
  assert.notEqual(rotated.refresh_token, tok.refresh_token);

  // Replaying old refresh token fails AND revokes family
  await assert.rejects(() =>
    refreshOAuthToken(db, { refreshToken: tok.refresh_token, clientId: dcr.client_id })
  );
  const afterReplay = await introspectOAuthToken(db, rotated.access_token);
  assert.equal(afterReplay.active, false);

  // Confidential client_credentials + revoke
  const svc = await createOAuthClient(db, {
    clientName: 'CI Agent',
    clientType: 'confidential',
    redirectUris: [],
    grantTypes: ['client_credentials'],
    allowedScopes: ['quran:read', 'mcp:admin']
  });
  const svcTok = await issueClientCredentialsToken(db, {
    clientId: svc.client_id,
    clientSecret: svc.client_secret,
    requestedScope: 'quran:read'
  });
  assert.equal((await introspectOAuthToken(db, svcTok.access_token)).active, true);

  // Confidential client can introspect via RFC 7662 client_id + client_secret
  const introspectRes = await handleOAuthIntrospectRequest(
    db,
    new Request('https://midad.example/oauth/introspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        token: svcTok.access_token,
        client_id: svc.client_id,
        client_secret: svc.client_secret
      }).toString()
    })
  );
  assert.equal(introspectRes.status, 200);
  const introspectJson = await introspectRes.json();
  assert.equal(introspectJson.active, true);

  await revokeOAuthToken(db, svcTok.access_token);
  assert.equal((await introspectOAuthToken(db, svcTok.access_token)).active, false);
});

test('OAuth consent security warning analyzer & RFC 7591 DCR validation', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // Reject unsafe javascript: client_uri in DCR
  await assert.rejects(() =>
    registerDynamicClient(db, {
      client_name: 'Unsafe Client',
      redirect_uris: ['https://example.com/cb'],
      client_uri: 'javascript:alert(1)'
    })
  );

  // Register confidential DCR client requesting clamped admin scope + safe scopes
  const dcrConf = await registerDynamicClient(db, {
    client_name: 'Local Sandbox DCR',
    redirect_uris: ['http://localhost:8080/callback'],
    token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token', 'client_credentials'],
    response_types: ['code'],
    client_uri: 'https://sandbox.example',
    scope: 'quran:read search:read mcp:admin'
  });
  assert.ok(dcrConf.client_secret?.startsWith('midad_cs_'));
  assert.deepEqual(dcrConf.clamped_scopes, ['mcp:admin']);

  const dcrRecord = await getOAuthClient(db, dcrConf.client_id);
  assert.ok(dcrRecord);

  // Analyze consent for DCR + localhost redirect + clamped scope
  const dcrAnalysis = analyzeOAuthConsentRequest({
    client: dcrRecord,
    userPermissions: ['qke.mcp.manage'],
    requestedScopeString: 'quran:read search:read mcp:admin',
    redirectUri: 'http://localhost:8080/callback'
  });
  const dcrCodes = dcrAnalysis.warnings.map((w) => w.code);
  assert.ok(dcrCodes.includes('unverified_dcr'));
  assert.ok(dcrCodes.includes('non_https_redirect'));
  assert.ok(dcrCodes.includes('scope_clamped'));

  // Analyze consent for Admin-registered client with elevated admin scopes
  const adminClient = await createOAuthClient(db, {
    clientName: 'Admin Ops Client',
    clientType: 'public',
    redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
    allowedScopes: ['quran:read', 'users:manage', 'mcp:admin'],
    registrationSource: 'admin'
  });
  const adminRecord = await getOAuthClient(db, adminClient.client_id);
  assert.ok(adminRecord);

  const adminAnalysis = analyzeOAuthConsentRequest({
    client: adminRecord,
    userPermissions: ['qke.users.manage', 'qke.mcp.manage'],
    requestedScopeString: 'quran:read users:manage mcp:admin',
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect'
  });
  assert.ok(adminAnalysis.warnings.some((w) => w.code === 'elevated_scopes' && w.severity === 'high'));
  assert.equal(adminAnalysis.availableScopes.find((s) => s.scope === 'mcp:admin')?.elevated, true);
  assert.equal(adminAnalysis.availableScopes.find((s) => s.scope === 'quran:read')?.elevated, false);
});
