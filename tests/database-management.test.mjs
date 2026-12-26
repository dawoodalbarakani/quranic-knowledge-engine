import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  IMMUTABLE_SYSTEM_TABLES,
  createApiKey,
  createDatabaseRow,
  createStandaloneDb,
  deleteDatabaseRow,
  deleteDatabaseRecord,
  exportDatabaseSnapshot,
  getDatabaseOverview,
  handleJsonRpcMessage,
  hashPassword,
  inspectDatabaseTable,
  listDatabaseTables,
  permissionsToScopes,
  runDatabaseMaintenance,
  runSafeDatabaseQuery,
  renderOAuthConsentHtml,
  updateDatabaseRow,
  validateDatabaseSqlQuery
} from '../apps/mcp/dist/index.js';

function createTempDbFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-db-mgmt-test-'));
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
    CREATE TABLE quran_surahs (surah_number INTEGER PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT, verse_count INTEGER NOT NULL);
    CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL REFERENCES quran_surahs(surah_number), ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL);
    CREATE INDEX idx_verses_surah_ayah ON quran_verses(surah_number, ayah_number);
    CREATE TABLE sources (id TEXT PRIMARY KEY, name TEXT NOT NULL, amount INTEGER, token_sha256 TEXT, generated_label TEXT GENERATED ALWAYS AS (name || '-generated') VIRTUAL);
    CREATE TABLE claim_sources (left_id TEXT NOT NULL, right_id TEXT NOT NULL, note TEXT, PRIMARY KEY(left_id, right_id));
  `);
  raw.prepare('INSERT INTO qke_roles VALUES (?, ?, ?)').run('r-admin', 'qke_administrator', 'Admin');
  for (const [id, key] of [
    ['p1', 'qke.mcp.manage'],
    ['p2', 'qke.audit.read'],
    ['p3', 'qke.users.manage']
  ]) {
    raw.prepare('INSERT INTO qke_permissions VALUES (?, ?, ?)').run(id, key, key);
    raw.prepare('INSERT INTO qke_role_permissions VALUES (?, ?)').run('r-admin', id);
  }
  raw.prepare('INSERT INTO quran_surahs VALUES (?, ?, ?, ?)').run(1, 'الفاتحة', 'Al-Fatihah', 7);
  raw.prepare('INSERT INTO quran_verses VALUES (?, ?, ?, ?)').run(
    'v-1-1',
    1,
    1,
    'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ'
  );
  raw.close();

  const db = createStandaloneDb();
  return { db, dir };
}

test('SQL validator enforces read-only rules, blocks multi-statements, DDL, and immutable tables', () => {
  assert.equal(validateDatabaseSqlQuery('SELECT * FROM quran_verses LIMIT 10;', 'read').ok, true);
  assert.equal(validateDatabaseSqlQuery('WITH t AS (SELECT 1 AS a) SELECT * FROM t', 'read').ok, true);

  // Blocks writes and DDL in read mode
  assert.equal(validateDatabaseSqlQuery('DELETE FROM quran_verses WHERE id = \'x\'', 'read').ok, false);
  assert.equal(validateDatabaseSqlQuery('DROP TABLE quran_verses', 'read').ok, false);
  assert.equal(validateDatabaseSqlQuery('PRAGMA writable_schema = ON', 'read').ok, false);

  // Blocks multi-statements even with comment obfuscation
  assert.equal(validateDatabaseSqlQuery('SELECT 1; DROP TABLE qke_users', 'read').ok, false);
  assert.equal(
    validateDatabaseSqlQuery("SELECT ';--ok' AS safe FROM quran_verses", 'read').ok,
    true
  );

  // Write mode requires explicit WHERE on UPDATE/DELETE and blocks DDL & immutable tables
  assert.equal(validateDatabaseSqlQuery('DELETE FROM quran_verses', 'write').ok, false);
  assert.equal(validateDatabaseSqlQuery("DELETE FROM quran_verses WHERE id = 'v-1-1'", 'write').ok, false);
  assert.equal(validateDatabaseSqlQuery('DROP TABLE quran_verses', 'write').ok, false);
  for (const immutable of IMMUTABLE_SYSTEM_TABLES) {
    assert.equal(
      validateDatabaseSqlQuery(`DELETE FROM ${immutable} WHERE id = '1'`, 'write').ok,
      false
    );
  }
});

test('Database overview, schema/FK/index inspection, secret redaction, and snapshot export', async (t) => {
  const { db, dir } = createTempDbFixture();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'db-admin-1';
  const pwHash = await hashPassword('SuperStrongAdmin99!');
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'dbadmin@example.com', 'DB Admin', pwHash, new Date().toISOString()]
  );

  const overview = await getDatabaseOverview(db);
  assert.equal(overview.driver, 'sqlite');
  assert.ok(overview.tableCount >= 7);

  const tables = await listDatabaseTables(db);
  assert.ok(tables.some((tbl) => tbl.name === 'quran_verses' && tbl.indexCount >= 1));

  const versesInsp = await inspectDatabaseTable(db, 'quran_verses');
  assert.equal(versesInsp.totalRows, 1);
  assert.ok(versesInsp.foreignKeys.some((fk) => fk.referencedTable === 'quran_surahs'));
  assert.ok(versesInsp.indexes.some((ix) => ix.name === 'idx_verses_surah_ayah'));

  // Secret columns are always redacted in table inspection and SQL query output
  const usersInsp = await inspectDatabaseTable(db, 'qke_users');
  assert.equal(usersInsp.rows[0]?.password_hash, '••• [redacted]');
  const queryOut = await runSafeDatabaseQuery(db, {
    sql: 'SELECT email, password_hash FROM qke_users',
    mode: 'read'
  });
  assert.equal(queryOut.rows[0]?.password_hash, '••• [redacted]');

  // API key hash is also redacted in snapshot export
  await createApiKey(db, {
    label: 'DB Export Key',
    ownerUserId: adminId,
    tokenKind: 'api_key',
    scopes: ['db:read']
  });
  const snapshot = await exportDatabaseSnapshot(db);
  assert.equal(snapshot.format, 'midad-db-snapshot-v1');
  assert.ok(/^[a-f0-9]{64}$/.test(snapshot.checksumSha256));
  const dumpedUsers = snapshot.tables.qke_users?.rows ?? [];
  assert.equal(dumpedUsers[0]?.password_hash, '••• [redacted]');
  const dumpedKeys = snapshot.tables.qke_mcp_api_keys?.rows ?? [];
  assert.equal(dumpedKeys[0]?.key_sha256, '••• [redacted]');
});

test('OAuth consent HTML presents explicit scope choices and security warnings safely', () => {
  const html = renderOAuthConsentHtml({
    locale: 'ar',
    clientName: '<untrusted-client>',
    clientId: 'client-123',
    registrationSource: 'dcr',
    redirectHost: 'localhost:4321',
    userEmail: 'admin@example.com',
    scopes: ['quran:read', 'db:admin'],
    warnings: [{
      code: 'elevated_scopes', severity: 'high',
      titleEn: 'Privileged scopes', titleAr: 'صلاحيات مرتفعة',
      descriptionEn: 'Administrative write access.', descriptionAr: 'صلاحيات إدارية للكتابة.'
    }],
    csrfToken: 'csrf-value',
    hiddenFields: { response_type: 'code', client_id: 'client-123', scope: 'quran:read db:admin', redirect_uri: 'http://localhost:4321/callback' }
  });
  assert.match(html, /name="scopes" value="quran:read" checked/);
  assert.match(html, /name="scopes" value="db:admin" checked/);
  assert.match(html, /scope_selection_submitted/);
  assert.match(html, /صلاحيات مرتفعة/);
  assert.match(html, /&lt;untrusted-client&gt;/);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /name="scope" value="quran:read db:admin"/);
  assert.match(html, /name="response_type" value="code"/);
});

test('Safe row deletion blocks immutable tables and maintenance runs cleanly', async (t) => {
  const { db, dir } = createTempDbFixture();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  await assert.rejects(
    () =>
      deleteDatabaseRow(db, {
        table: 'qke_mcp_audit_logs',
        primaryKeyColumn: 'id',
        primaryKeyValue: 'anything'
      }),
    /immutable/i
  );

  await db.query("INSERT INTO sources (id,name,amount) VALUES ('v-temp','temporary',1)");
  const del = await deleteDatabaseRow(db, {
    table: 'sources',
    primaryKeyColumn: 'id',
    primaryKeyValue: 'v-temp'
  });
  assert.equal(del.deletedCount, 1);

  const ic = await runDatabaseMaintenance(db, 'integrity_check');
  assert.equal(ic.ok, true);
  const an = await runDatabaseMaintenance(db, 'analyze');
  assert.equal(an.ok, true);
});

test('Schema-driven CRUD validates columns, redacts secrets, and supports composite primary keys', async (t) => {
  const { db, dir } = createTempDbFixture();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const created = await createDatabaseRow(db, { table: 'sources', values: { id: 'rec-1', name: 'first', amount: 7 } });
  assert.equal(created.row.id, 'rec-1');
  assert.equal(created.row.generated_label, 'first-generated');

  await assert.rejects(
    () => createDatabaseRow(db, { table: 'sources', values: { id: 'rec-2', name: 'bad', token_sha256: 'secret' } }),
    /protected|writable/i
  );
  await assert.rejects(
    () => createDatabaseRow(db, { table: 'sources', values: { id: 'rec-2', name: 'bad', generated_label: 'forged' } }),
    /protected|writable/i
  );

  const updated = await updateDatabaseRow(db, { table: 'sources', primaryKey: { id: 'rec-1' }, values: { name: 'updated', amount: 9 } });
  assert.equal(updated.row.name, 'updated');
  assert.equal(updated.row.generated_label, 'updated-generated');
  await assert.rejects(
    () => updateDatabaseRow(db, { table: 'sources', primaryKey: { id: 'rec-1' }, values: { token_sha256: 'nope' } }),
    /protected|writable/i
  );

  await db.query("INSERT INTO claim_sources(left_id,right_id,note) VALUES ('a','b','link')");
  const composite = await updateDatabaseRow(db, { table: 'claim_sources', primaryKey: { left_id: 'a', right_id: 'b' }, values: { note: 'changed' } });
  assert.equal(composite.row.note, 'changed');
  const deleted = await deleteDatabaseRecord(db, { table: 'claim_sources', primaryKey: { left_id: 'a', right_id: 'b' } });
  assert.equal(deleted.deletedCount, 1);
  await assert.rejects(
    () => deleteDatabaseRecord(db, { table: 'quran_verses', primaryKey: { id: 'v-1-1' } }),
    /immutable/i
  );
});

test('MCP database tools enforce db:read / db:admin scopes and two-step confirmation', async (t) => {
  const { db, dir } = createTempDbFixture();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'mcp-db-admin';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'mcpdb@example.com', 'MCP DB Admin', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles VALUES ($1, $2)', [adminId, 'r-admin']);

  const adminScopes = permissionsToScopes(['qke.mcp.manage', 'qke.audit.read', 'qke.users.manage']);
  assert.ok(adminScopes.includes('db:read'));
  assert.ok(adminScopes.includes('db:admin'));

  const readOnlyPrincipal = {
    userId: adminId,
    email: 'mcpdb@example.com',
    displayName: 'Read Principal',
    roles: ['qke_administrator'],
    permissions: ['qke.mcp.manage', 'qke.audit.read'],
    scopes: ['db:read'],
    authMethod: 'bearer_pat',
    credentialId: 'k-ro',
    clientName: 'Test Agent'
  };

  // db:read succeeds on db_query_readonly
  const roRes = await handleJsonRpcMessage(
    db,
    readOnlyPrincipal,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'db_query_readonly', arguments: { sql: 'SELECT COUNT(*) AS cnt FROM quran_verses' } }
    },
    'https://midad.example'
  );
  assert.equal(roRes.response?.result?.isError, undefined);
  assert.equal(roRes.response?.result?.structuredContent?.result?.rows?.[0]?.cnt, 1);

  // db:read is denied on db_maintenance (requires db:admin)
  const deniedMaint = await handleJsonRpcMessage(
    db,
    readOnlyPrincipal,
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'db_maintenance', arguments: { operation: 'integrity_check' } }
    },
    'https://midad.example'
  );
  assert.equal(deniedMaint.response?.result?.isError, true);

  // db:admin gets two-step confirmation challenge then executes with token
  const adminPrincipal = { ...readOnlyPrincipal, scopes: ['db:read', 'db:admin'] };
  const createPreview = await handleJsonRpcMessage(db, adminPrincipal, {
    jsonrpc: '2.0', id: 5, method: 'tools/call',
    params: { name: 'db_create_row', arguments: { table: 'sources', values: { id: 'mcp-row-1', name: 'MCP created', amount: 3 } } }
  }, 'https://midad.example');
  const createToken = createPreview.response?.result?.structuredContent?.confirmationToken;
  assert.ok(createToken);
  const createResult = await handleJsonRpcMessage(db, adminPrincipal, {
    jsonrpc: '2.0', id: 6, method: 'tools/call',
    params: { name: 'db_create_row', arguments: { table: 'sources', values: { id: 'mcp-row-1', name: 'MCP created', amount: 3 }, confirmationToken: createToken } }
  }, 'https://midad.example');
  assert.equal(createResult.response?.result?.structuredContent?.created?.row?.id, 'mcp-row-1');

  const updatePreview = await handleJsonRpcMessage(db, adminPrincipal, {
    jsonrpc: '2.0', id: 7, method: 'tools/call',
    params: { name: 'db_update_row', arguments: { table: 'sources', primaryKey: { id: 'mcp-row-1' }, values: { name: 'MCP updated' } } }
  }, 'https://midad.example');
  const updateToken = updatePreview.response?.result?.structuredContent?.confirmationToken;
  assert.ok(updateToken);
  const updateResult = await handleJsonRpcMessage(db, adminPrincipal, {
    jsonrpc: '2.0', id: 8, method: 'tools/call',
    params: { name: 'db_update_row', arguments: { table: 'sources', primaryKey: { id: 'mcp-row-1' }, values: { name: 'MCP updated' }, confirmationToken: updateToken } }
  }, 'https://midad.example');
  assert.equal(updateResult.response?.result?.structuredContent?.updated?.row?.name, 'MCP updated');

  const deletePreview = await handleJsonRpcMessage(db, adminPrincipal, {
    jsonrpc: '2.0', id: 9, method: 'tools/call',
    params: { name: 'db_delete_record', arguments: { table: 'sources', primaryKey: { id: 'mcp-row-1' } } }
  }, 'https://midad.example');
  const deleteToken = deletePreview.response?.result?.structuredContent?.confirmationToken;
  assert.ok(deleteToken);
  const deleteResult = await handleJsonRpcMessage(db, adminPrincipal, {
    jsonrpc: '2.0', id: 10, method: 'tools/call',
    params: { name: 'db_delete_record', arguments: { table: 'sources', primaryKey: { id: 'mcp-row-1' }, confirmationToken: deleteToken } }
  }, 'https://midad.example');
  assert.equal(deleteResult.response?.result?.structuredContent?.deleted?.deletedCount, 1);
  const dryMaint = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'db_maintenance', arguments: { operation: 'integrity_check' } }
    },
    'https://midad.example'
  );
  const token = dryMaint.response?.result?.structuredContent?.confirmationToken;
  assert.ok(token);

  const execMaint = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'db_maintenance', arguments: { operation: 'integrity_check', confirmationToken: token } }
    },
    'https://midad.example'
  );
  assert.equal(execMaint.response?.result?.isError, undefined);
  assert.equal(execMaint.response?.result?.structuredContent?.maintenance?.ok, true);
});
