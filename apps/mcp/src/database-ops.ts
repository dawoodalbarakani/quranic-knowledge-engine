import fs from 'node:fs';
import { sha256Hex } from './crypto.js';
import { resolveSqlitePath } from './db.js';
import type { McpDb, McpDbDriver } from './types.js';

export const ADMIN_MUTABLE_TABLES = new Set([
  'sources', 'source_references', 'knowledge_claims', 'claim_sources',
  'roots', 'lemmas', 'lexical_entries', 'word_analyses',
  'topics', 'topic_assignments', 'thematic_collections', 'collection_items',
  'entity_types', 'entities', 'entity_names', 'entity_mentions',
  'relation_predicates', 'entity_relationships', 'chronology_schemes', 'chronology_claims',
  'reports', 'report_verse_links', 'scholarly_assessments',
  'qke_pattern_collections', 'qke_pattern_collection_verses', 'qke_pattern_collection_qul_verses',
  'qke_reading_bookmarks'
]);

export const IMMUTABLE_SYSTEM_TABLES = new Set([
  'qke_mcp_audit_logs',
  'qke_morphology_review_events',
  'qke_morphology_license_events',
  'qke_pattern_collection_review_events',
  'claim_reviews',
  'import_batches',
  'qke_schema_migrations',
  'qke_auth_login_attempts',
  'qke_auth_sessions',
  'qke_mcp_oauth_codes',
  'qke_mcp_oauth_tokens',
  'qke_mcp_api_keys',
  'qke_mcp_oauth_clients',
  'qke_mcp_tool_policies',
  'qke_mcp_confirmations',
  'qke_users',
  'qke_roles',
  'qke_permissions',
  'qke_user_roles',
  'qke_role_permissions',
  'qke_morphology_source_datasets',
  'qke_uthmani_seed_manifest',
  'quran_surahs',
  'quran_verses',
  'quran_text_editions',
  'quran_verse_texts',
  'quran_word_occurrences',
  'qke_qul_datasets',
  'qke_qul_records',
  'qke_search_verse_documents',
  'qke_search_word_documents',
  'qke_staging_verse_records',
  'qke_staging_word_records'
]);

const SECRET_COLUMN_RE =
  /^(password_hash|key_sha256|token_sha256|code_sha256|client_secret_sha256|email_hash|ip_hash|client_secret|access_token|refresh_token|private_key|api_key|secret)$/i;
const SERVER_MANAGED_COLUMN_RE = /^(created_at|updated_at|created_by_user_id|updated_by_user_id|last_login_at|last_seen_at|revoked_at|consumed_at|resolved_at|approved_at|rejected_at|deleted_at)$/i;

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;

export interface DbTableSummary {
  name: string;
  tableType: 'table' | 'view';
  estimatedRows: number;
  columnCount: number;
  indexCount: number;
  isImmutable: boolean;
}

export interface DbColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
  generated: boolean;
}

export interface DbIndexInfo {
  name: string;
  unique: boolean;
  columns: string[];
  definition?: string;
}

export interface DbForeignKeyInfo {
  column: string;
  referencedTable: string;
  referencedColumn: string;
  onDelete: string;
}

export interface DbMigrationRecord {
  version: string;
  appliedAt: string | null;
}

export interface DbOverview {
  driver: McpDbDriver;
  engineVersion: string;
  databaseName: string;
  databaseSizeBytes: number | null;
  tableCount: number;
  viewCount: number;
  totalRows: number;
  journalOrCacheInfo: string;
  migrations: DbMigrationRecord[];
  tables: DbTableSummary[];
}

export interface DbTableInspection {
  table: string;
  tableType: 'table' | 'view';
  isImmutable: boolean;
  primaryKeyColumns: string[];
  columns: DbColumnInfo[];
  indexes: DbIndexInfo[];
  foreignKeys: DbForeignKeyInfo[];
  totalRows: number;
  page: number;
  pageSize: number;
  rows: Record<string, unknown>[];
}

export interface DbSqlValidation {
  ok: boolean;
  normalizedSql: string;
  statementKind: string;
  reason?: string;
}

export interface DbQueryExecutionResult {
  mode: 'read' | 'write';
  statementKind: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  totalReturned: number;
  truncated: boolean;
  durationMs: number;
}

export function assertValidIdentifier(name: string, label = 'identifier'): string {
  const clean = name.trim();
  if (!IDENT_RE.test(clean)) {
    throw Object.assign(new Error(`Invalid SQL ${label}: "${name}".`), { status: 400 });
  }
  return clean;
}

function quoteIdent(name: string): string {
  const valid = assertValidIdentifier(name);
  return `"${valid.replace(/"/g, '""')}"`;
}

export function redactRowSecrets(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(row)) {
    if (SECRET_COLUMN_RE.test(key) && val !== null && val !== undefined && String(val).length > 0) {
      out[key] = '••• [redacted]';
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Strip comments and string literals from SQL so structural validation
 * cannot be bypassed by comments or obscured multi-statement semicolons.
 */
function scanSqlSkeleton(rawSql: string): {
  tokens: string[];
  hasInternalSemicolon: boolean;
  trimmed: string;
} {
  let trimmed = rawSql.trim();
  if (trimmed.endsWith(';')) {
    trimmed = trimmed.slice(0, -1).trim();
  }

  let skeleton = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  while (i < trimmed.length) {
    const ch = trimmed[i]!;
    const next = trimmed[i + 1];

    if (inSingle) {
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingle = false;
      }
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
      }
      skeleton += ch;
      i += 1;
      continue;
    }

    if (ch === '-' && next === '-') {
      while (i < trimmed.length && trimmed[i] !== '\n') i += 1;
      skeleton += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < trimmed.length - 1 && !(trimmed[i] === '*' && trimmed[i + 1] === '/')) {
        i += 1;
      }
      i += 2;
      skeleton += ' ';
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      skeleton += ' __STR__ ';
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      skeleton += ch;
      i += 1;
      continue;
    }
    skeleton += ch;
    i += 1;
  }

  const hasInternalSemicolon = skeleton.includes(';');
  const tokens = skeleton
    .toUpperCase()
    .split(/[^A-Z0-9_"]+/)
    .map((t) => t.replace(/"/g, ''))
    .filter(Boolean);

  return { tokens, hasInternalSemicolon, trimmed };
}

const READ_BLOCKED_KEYWORDS = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'REPLACE',
  'DROP',
  'ALTER',
  'CREATE',
  'TRUNCATE',
  'ATTACH',
  'DETACH',
  'VACUUM',
  'REINDEX',
  'GRANT',
  'REVOKE',
  'COPY',
  'CALL',
  'DO',
  'EXEC',
  'EXECUTE',
  'MERGE',
  'UPSERT'
]);

const WRITE_DDL_BLOCKED = new Set([
  'DROP',
  'ALTER',
  'CREATE',
  'TRUNCATE',
  'ATTACH',
  'DETACH',
  'VACUUM',
  'REINDEX',
  'GRANT',
  'REVOKE',
  'COPY',
  'PRAGMA',
  'DO',
  'CALL'
]);

export function validateDatabaseSqlQuery(rawSql: string, mode: 'read' | 'write'): DbSqlValidation {
  if (typeof rawSql !== 'string' || !rawSql.trim()) {
    return { ok: false, normalizedSql: '', statementKind: 'EMPTY', reason: 'SQL query cannot be empty.' };
  }
  if (rawSql.length > 16_000) {
    return { ok: false, normalizedSql: '', statementKind: 'TOO_LONG', reason: 'SQL query exceeds 16,000 characters.' };
  }

  const { tokens, hasInternalSemicolon, trimmed } = scanSqlSkeleton(rawSql);
  if (tokens.length === 0) {
    return { ok: false, normalizedSql: '', statementKind: 'EMPTY', reason: 'SQL query contains no executable tokens.' };
  }
  if (hasInternalSemicolon) {
    return {
      ok: false,
      normalizedSql: trimmed,
      statementKind: tokens[0] ?? 'MULTI',
      reason: 'Multi-statement SQL queries are blocked.'
    };
  }

  const first = tokens[0]!;
  if (mode === 'read') {
    if (!['SELECT', 'WITH', 'EXPLAIN', 'PRAGMA'].includes(first)) {
      return {
        ok: false,
        normalizedSql: trimmed,
        statementKind: first,
        reason: `Read-only mode only permits SELECT, WITH, EXPLAIN, or read-only PRAGMA statements (got ${first}).`
      };
    }
    if (first === 'PRAGMA' && (trimmed.includes('=') || tokens.includes('WRITABLE_SCHEMA'))) {
      return {
        ok: false,
        normalizedSql: trimmed,
        statementKind: 'PRAGMA',
        reason: 'PRAGMA assignments are not permitted in read-only mode.'
      };
    }
    for (const tok of tokens) {
      if (READ_BLOCKED_KEYWORDS.has(tok)) {
        return {
          ok: false,
          normalizedSql: trimmed,
          statementKind: first,
          reason: `Keyword "${tok}" is blocked in read-only SQL mode.`
        };
      }
    }
    return { ok: true, normalizedSql: trimmed, statementKind: first };
  }

  // Write mode: guarded INSERT / UPDATE / DELETE only
  if (!['INSERT', 'UPDATE', 'DELETE'].includes(first)) {
    return {
      ok: false,
      normalizedSql: trimmed,
      statementKind: first,
      reason: `Guarded write console only accepts INSERT, UPDATE, or DELETE statements (got ${first}).`
    };
  }
  const targetIndex = first === 'INSERT' ? tokens.indexOf('INTO') + 1 : first === 'UPDATE' ? 1 : tokens.indexOf('FROM') + 1;
  const targetTable = tokens[targetIndex]?.toLowerCase() ?? '';
  if (!ADMIN_MUTABLE_TABLES.has(targetTable)) {
    return {
      ok: false,
      normalizedSql: trimmed,
      statementKind: first,
      reason: `Table "${targetTable || '(unknown)'}" is not enabled for direct SQL writes. Use the approved table CRUD interface.`
    };
  }

  for (const tok of tokens) {
    if (WRITE_DDL_BLOCKED.has(tok)) {
      return {
        ok: false,
        normalizedSql: trimmed,
        statementKind: first,
        reason: `DDL/system keyword "${tok}" is blocked in the SQL console.`
      };
    }
    const lowerTok = tok.toLowerCase();
    if (IMMUTABLE_SYSTEM_TABLES.has(lowerTok)) {
      return {
        ok: false,
        normalizedSql: trimmed,
        statementKind: first,
        reason: `Table "${lowerTok}" is immutable and cannot be modified.`
      };
    }
  }
  if ((first === 'UPDATE' || first === 'DELETE') && !tokens.includes('WHERE')) {
    return {
      ok: false,
      normalizedSql: trimmed,
      statementKind: first,
      reason: `${first} statements must include an explicit WHERE clause.`
    };
  }

  return { ok: true, normalizedSql: trimmed, statementKind: first };
}

async function listCatalogObjects(db: McpDb): Promise<Array<{ name: string; tableType: 'table' | 'view' }>> {
  if (db.driver === 'postgres') {
    const res = await db.query<{ table_name: string; table_type: string }>(
      `SELECT table_name, table_type
       FROM information_schema.tables
       WHERE table_schema = 'public'
       ORDER BY table_name ASC`
    );
    return res.rows.map((r) => ({
      name: String(r.table_name),
      tableType: String(r.table_type).toUpperCase().includes('VIEW') ? 'view' : 'table'
    }));
  }

  const res = await db.query<{ name: string; type: string }>(
    `SELECT name, type
     FROM sqlite_master
     WHERE type IN ('table', 'view')
       AND name NOT LIKE 'sqlite_%'
     ORDER BY name ASC`
  );
  return res.rows.map((r) => ({
    name: String(r.name),
    tableType: r.type === 'view' ? 'view' : 'table'
  }));
}

async function getTableColumns(db: McpDb, table: string): Promise<DbColumnInfo[]> {
  const safeTable = assertValidIdentifier(table, 'table');
  if (db.driver === 'postgres') {
    const [colsRes, pkRes] = await Promise.all([
      db.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null; is_generated: string; is_identity: string }>(
        `SELECT column_name, data_type, is_nullable, column_default, is_generated, is_identity
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1
         ORDER BY ordinal_position ASC`,
        [safeTable]
      ),
      db.query<{ column_name: string }>(
        `SELECT kcu.column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
         WHERE tc.table_schema = 'public' AND tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY'`,
        [safeTable]
      )
    ]);
    const pks = new Set(pkRes.rows.map((r) => String(r.column_name)));
    return colsRes.rows.map((c) => ({
      name: String(c.column_name),
      type: String(c.data_type),
      notNull: c.is_nullable === 'NO',
      defaultValue: c.column_default !== null ? String(c.column_default) : null,
      primaryKey: pks.has(String(c.column_name)),
      generated: c.is_generated === 'ALWAYS' || c.is_identity === 'YES'
    }));
  }

  const res = await db.query<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
    pk: number;
    hidden: number;
  }>(`PRAGMA table_xinfo(${quoteIdent(safeTable)})`);
  return res.rows.map((c) => ({
    name: String(c.name),
    type: String(c.type || 'TEXT'),
    notNull: Number(c.notnull) === 1,
    defaultValue: c.dflt_value !== null && c.dflt_value !== undefined ? String(c.dflt_value) : null,
    primaryKey: Number(c.pk) > 0,
    generated: Number(c.hidden ?? 0) > 0
  }));
}

async function getTableIndexes(db: McpDb, table: string): Promise<DbIndexInfo[]> {
  const safeTable = assertValidIdentifier(table, 'table');
  if (db.driver === 'postgres') {
    const res = await db.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef
       FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = $1
       ORDER BY indexname ASC`,
      [safeTable]
    );
    return res.rows.map((r) => {
      const def = String(r.indexdef);
      const colMatch = /\(([^)]+)\)/.exec(def);
      const cols = colMatch
        ? colMatch[1]!.split(',').map((c) => c.trim().replace(/"/g, ''))
        : [];
      return {
        name: String(r.indexname),
        unique: /CREATE UNIQUE INDEX/i.test(def),
        columns: cols,
        definition: def
      };
    });
  }

  const idxList = await db.query<{ name: string; unique: number }>(`PRAGMA index_list(${quoteIdent(safeTable)})`);
  const indexes: DbIndexInfo[] = [];
  for (const idx of idxList.rows) {
    const idxName = String(idx.name);
    if (!IDENT_RE.test(idxName)) continue;
    const colsRes = await db.query<{ name: string | null }>(`PRAGMA index_info(${quoteIdent(idxName)})`);
    indexes.push({
      name: idxName,
      unique: Number(idx.unique) === 1,
      columns: colsRes.rows.map((c) => (c.name ? String(c.name) : '(expr)'))
    });
  }
  return indexes;
}

async function getTableForeignKeys(db: McpDb, table: string): Promise<DbForeignKeyInfo[]> {
  const safeTable = assertValidIdentifier(table, 'table');
  if (db.driver === 'postgres') {
    const res = await db.query<{
      column_name: string;
      foreign_table_name: string;
      foreign_column_name: string;
      delete_rule: string;
    }>(
      `SELECT kcu.column_name,
              ccu.table_name AS foreign_table_name,
              ccu.column_name AS foreign_column_name,
              rc.delete_rule
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       JOIN information_schema.referential_constraints rc
         ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public' AND tc.table_name = $1`,
      [safeTable]
    );
    return res.rows.map((r) => ({
      column: String(r.column_name),
      referencedTable: String(r.foreign_table_name),
      referencedColumn: String(r.foreign_column_name),
      onDelete: String(r.delete_rule)
    }));
  }

  const res = await db.query<{ from: string; table: string; to: string; on_delete: string }>(
    `PRAGMA foreign_key_list(${quoteIdent(safeTable)})`
  );
  return res.rows.map((r) => ({
    column: String(r.from),
    referencedTable: String(r.table),
    referencedColumn: String(r.to || 'id'),
    onDelete: String(r.on_delete || 'NO ACTION')
  }));
}

export async function listDatabaseTables(db: McpDb): Promise<DbTableSummary[]> {
  const objects = await listCatalogObjects(db);
  const summaries: DbTableSummary[] = [];

  for (const obj of objects) {
    if (!IDENT_RE.test(obj.name)) continue;
    const [cols, idxs, countRes] = await Promise.all([
      getTableColumns(db, obj.name),
      obj.tableType === 'table' ? getTableIndexes(db, obj.name) : Promise.resolve([]),
      db.query<{ c: number | string }>(`SELECT COUNT(*) AS c FROM ${quoteIdent(obj.name)}`).catch(() => ({
        rows: [{ c: 0 }],
        rowCount: 1
      }))
    ]);
    summaries.push({
      name: obj.name,
      tableType: obj.tableType,
      estimatedRows: Number(countRes.rows[0]?.c ?? 0),
      columnCount: cols.length,
      indexCount: idxs.length,
      isImmutable: obj.tableType !== 'table' || !ADMIN_MUTABLE_TABLES.has(obj.name)
    });
  }

  return summaries;
}

export async function getDatabaseOverview(db: McpDb): Promise<DbOverview> {
  const tables = await listDatabaseTables(db);
  const tableCount = tables.filter((t) => t.tableType === 'table').length;
  const viewCount = tables.filter((t) => t.tableType === 'view').length;
  const totalRows = tables.reduce((acc, t) => acc + t.estimatedRows, 0);

  if (db.driver === 'postgres') {
    const [verRes, sizeRes, migRes] = await Promise.all([
      db.query<{ v: string; db: string }>('SELECT version() AS v, current_database() AS db'),
      db.query<{ sz: number | string }>('SELECT pg_database_size(current_database()) AS sz'),
      db
        .query<{ version: string; applied_at: string }>(
          'SELECT version, applied_at FROM qke_schema_migrations ORDER BY version ASC'
        )
        .catch(() => ({ rows: [] as Array<{ version: string; applied_at: string }>, rowCount: 0 }))
    ]);
    const rawVer = String(verRes.rows[0]?.v ?? 'PostgreSQL');
    return {
      driver: 'postgres',
      engineVersion: rawVer.split(',')[0] ?? rawVer,
      databaseName: String(verRes.rows[0]?.db ?? 'qke'),
      databaseSizeBytes: Number(sizeRes.rows[0]?.sz ?? 0),
      tableCount,
      viewCount,
      totalRows,
      journalOrCacheInfo: 'PostgreSQL MVCC pool',
      migrations: migRes.rows.map((m) => ({ version: String(m.version), appliedAt: String(m.applied_at) })),
      tables
    };
  }

  const sqlitePath = resolveSqlitePath();
  let sizeBytes: number | null = null;
  if (sqlitePath !== ':memory:' && fs.existsSync(sqlitePath)) {
    try {
      sizeBytes = fs.statSync(sqlitePath).size;
      const walPath = `${sqlitePath}-wal`;
      if (fs.existsSync(walPath)) sizeBytes += fs.statSync(walPath).size;
    } catch {
      sizeBytes = null;
    }
  }

  const [verRes, jmRes] = await Promise.all([
    db.query<{ v: string }>('SELECT sqlite_version() AS v'),
    db.query<{ journal_mode: string }>('PRAGMA journal_mode')
  ]);
  const hasMigrationsTable = tables.some((t) => t.name === 'qke_schema_migrations');
  const migrations: DbMigrationRecord[] = hasMigrationsTable
    ? (
        await db
          .query<{ version: string; applied_at: string }>(
            'SELECT version, applied_at FROM qke_schema_migrations ORDER BY version ASC'
          )
          .catch(() => ({ rows: [] as Array<{ version: string; applied_at: string }> }))
      ).rows.map((r) => ({ version: String(r.version), appliedAt: String(r.applied_at) }))
    : [
        {
          version: 'sqlite-unified-schema (001–012)',
          appliedAt: null
        }
      ];

  return {
    driver: 'sqlite',
    engineVersion: `SQLite ${verRes.rows[0]?.v ?? '3'} (node:sqlite)`,
    databaseName: sqlitePath,
    databaseSizeBytes: sizeBytes,
    tableCount,
    viewCount,
    totalRows,
    journalOrCacheInfo: `journal_mode=${String(jmRes.rows[0]?.journal_mode ?? 'wal').toUpperCase()}`,
    migrations,
    tables
  };
}

export async function inspectDatabaseTable(
  db: McpDb,
  tableName: string,
  options: {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    sortDir?: 'ASC' | 'DESC' | 'asc' | 'desc';
  } = {}
): Promise<DbTableInspection> {
  const safeTable = assertValidIdentifier(tableName, 'table');
  const catalog = await listCatalogObjects(db);
  const found = catalog.find((c) => c.name === safeTable);
  if (!found) {
    throw Object.assign(new Error(`Table "${safeTable}" does not exist.`), { status: 404 });
  }

  const [columns, indexes, foreignKeys] = await Promise.all([
    getTableColumns(db, safeTable),
    found.tableType === 'table' ? getTableIndexes(db, safeTable) : Promise.resolve([]),
    found.tableType === 'table' ? getTableForeignKeys(db, safeTable) : Promise.resolve([])
  ]);

  const primaryKeyColumns = columns.filter((c) => c.primaryKey).map((c) => c.name);
  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 25)));
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const offset = (page - 1) * pageSize;

  const colSet = new Set(columns.map((c) => c.name));
  const sortCol = options.sortBy && colSet.has(options.sortBy) ? options.sortBy : (primaryKeyColumns[0] ?? columns[0]?.name);
  const sortDir = String(options.sortDir ?? 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  const orderSql = sortCol ? `ORDER BY ${quoteIdent(sortCol)} ${sortDir}` : '';

  const searchNeedle = options.search?.trim() ?? '';
  let whereSql = '';
  const params: unknown[] = [];

  if (searchNeedle) {
    const searchableCols = columns.filter((c) => !SECRET_COLUMN_RE.test(c.name)).slice(0, 10);
    if (searchableCols.length > 0) {
      const escaped = searchNeedle.replace(/[\\%_]/g, '\\$&');
      params.push(`%${escaped}%`);
      const exprs = searchableCols.map((c) =>
        db.driver === 'postgres'
          ? `CAST(${quoteIdent(c.name)} AS TEXT) ILIKE $1 ESCAPE '\\'`
          : `LOWER(CAST(${quoteIdent(c.name)} AS TEXT)) LIKE LOWER($1) ESCAPE '\\'`
      );
      whereSql = `WHERE (${exprs.join(' OR ')})`;
    }
  }

  const countRes = await db.query<{ c: number | string }>(
    `SELECT COUNT(*) AS c FROM ${quoteIdent(safeTable)} ${whereSql}`,
    params
  );
  const totalRows = Number(countRes.rows[0]?.c ?? 0);

  const rowParams = [...params, pageSize, offset];
  const rowsRes = await db.query<Record<string, unknown>>(
    `SELECT * FROM ${quoteIdent(safeTable)} ${whereSql} ${orderSql} LIMIT $${rowParams.length - 1} OFFSET $${rowParams.length}`,
    rowParams
  );

  return {
    table: safeTable,
    tableType: found.tableType,
    isImmutable: found.tableType !== 'table' || !ADMIN_MUTABLE_TABLES.has(safeTable),
    primaryKeyColumns,
    columns,
    indexes,
    foreignKeys,
    totalRows,
    page,
    pageSize,
    rows: rowsRes.rows.map(redactRowSecrets)
  };
}

export async function runSafeDatabaseQuery(
  db: McpDb,
  options: {
    sql: string;
    mode?: 'read' | 'write';
    params?: readonly unknown[];
    maxRows?: number;
  }
): Promise<DbQueryExecutionResult> {
  const mode = options.mode === 'write' ? 'write' : 'read';
  const validation = validateDatabaseSqlQuery(options.sql, mode);
  if (!validation.ok) {
    throw Object.assign(new Error(validation.reason || 'SQL query rejected.'), { status: 400 });
  }

  const started = Date.now();
  const maxRows = Math.min(500, Math.max(1, Math.floor(options.maxRows ?? 200)));
  const res = await db.query<Record<string, unknown>>(validation.normalizedSql, options.params ?? []);
  const truncated = mode === 'read' && res.rows.length > maxRows;
  const sliced = mode === 'read' ? res.rows.slice(0, maxRows) : res.rows;
  const redacted = sliced.map(redactRowSecrets);
  const columns = redacted[0] ? Object.keys(redacted[0]) : [];

  return {
    mode,
    statementKind: validation.statementKind,
    columns,
    rows: redacted,
    rowCount: res.rowCount,
    totalReturned: redacted.length,
    truncated,
    durationMs: Date.now() - started
  };
}

export async function deleteDatabaseRow(
  db: McpDb,
  options: { table: string; primaryKeyColumn: string; primaryKeyValue: string | number }
): Promise<{ table: string; deletedCount: number }> {
  const safeTable = assertMutableTable(options.table);

  const cols = await getTableColumns(db, safeTable);
  const pkCols = cols.filter((c) => c.primaryKey).map((c) => c.name);
  if (cols.length === 0) {
    throw Object.assign(new Error(`Table "${safeTable}" not found.`), { status: 404 });
  }
  const safePkCol = assertValidIdentifier(options.primaryKeyColumn, 'primary key column');
  if (!pkCols.includes(safePkCol)) {
    throw Object.assign(new Error(`"${safePkCol}" is not a primary key of "${safeTable}".`), { status: 400 });
  }

  const res = await db.query(
    `DELETE FROM ${quoteIdent(safeTable)} WHERE ${quoteIdent(safePkCol)} = $1`,
    [options.primaryKeyValue]
  );
  return { table: safeTable, deletedCount: res.rowCount };
}

/**
 * Table CRUD is schema-driven but identifiers always come from the live catalog.
 * Secret material and generated columns are never writable through this surface.
 */
function assertMutableTable(table: string, tableType: 'table' | 'view' = 'table'): string {
  const safeTable = assertValidIdentifier(table, 'table');
  if (tableType !== 'table') throw Object.assign(new Error('Views are read-only.'), { status: 403 });
  if (!ADMIN_MUTABLE_TABLES.has(safeTable) || IMMUTABLE_SYSTEM_TABLES.has(safeTable)) {
    throw Object.assign(new Error(`Table "${safeTable}" is immutable and cannot be modified.`), { status: 403 });
  }
  return safeTable;
}

async function getMutableColumns(db: McpDb, table: string): Promise<{ columns: DbColumnInfo[]; primaryKeys: string[] }> {
  const catalog = await listCatalogObjects(db);
  const found = catalog.find((item) => item.name === table);
  if (!found) throw Object.assign(new Error(`Table "${table}" does not exist.`), { status: 404 });
  assertMutableTable(table, found.tableType);
  const columns = await getTableColumns(db, table);
  const primaryKeys = columns.filter((column) => column.primaryKey).map((column) => column.name);
  if (!primaryKeys.length) throw Object.assign(new Error('CRUD requires a primary key on the target table.'), { status: 409 });
  return { columns, primaryKeys };
}

function writableColumnNames(columns: DbColumnInfo[]): Set<string> {
  return new Set(columns.filter((column) => !column.primaryKey && !SECRET_COLUMN_RE.test(column.name)).map((column) => column.name));
}

export async function createDatabaseRow(
  db: McpDb,
  options: { table: string; values: Record<string, unknown> }
): Promise<{ table: string; row: Record<string, unknown> }> {
  const table = assertValidIdentifier(options.table, 'table');
  const { columns } = await getMutableColumns(db, table);
  const allowed = new Set(columns.filter((column) => !column.generated && !SECRET_COLUMN_RE.test(column.name) && !SERVER_MANAGED_COLUMN_RE.test(column.name)).map((column) => column.name));
  const entries = Object.entries(options.values ?? {}).filter(([key, value]) => value !== undefined && allowed.has(key));
  if (entries.length !== Object.keys(options.values ?? {}).length) {
    throw Object.assign(new Error('One or more fields are unknown, protected, or not writable.'), { status: 400 });
  }
  if (!entries.length) throw Object.assign(new Error('At least one writable field is required.'), { status: 400 });
  const names = entries.map(([key]) => quoteIdent(key));
  const params = entries.map(([, value]) => value);
  const placeholders = params.map((_, index) => `$${index + 1}`);
  const returning = columns.map((column) => quoteIdent(column.name)).join(', ');
  const result = await db.query<Record<string, unknown>>(
    `INSERT INTO ${quoteIdent(table)} (${names.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING ${returning}`,
    params
  );
  if (!result.rows[0]) throw Object.assign(new Error('Insert did not return the created row.'), { status: 500 });
  return { table, row: redactRowSecrets(result.rows[0]) };
}

export async function updateDatabaseRow(
  db: McpDb,
  options: { table: string; primaryKey: Record<string, unknown>; values: Record<string, unknown> }
): Promise<{ table: string; row: Record<string, unknown> }> {
  const table = assertValidIdentifier(options.table, 'table');
  const { columns, primaryKeys } = await getMutableColumns(db, table);
  const writable = new Set(columns.filter((column) => !column.primaryKey && !column.generated && !SECRET_COLUMN_RE.test(column.name) && !SERVER_MANAGED_COLUMN_RE.test(column.name) && !SERVER_MANAGED_COLUMN_RE.test(column.name)).map((column) => column.name));
  const entries = Object.entries(options.values ?? {}).filter(([key, value]) => value !== undefined && writable.has(key));
  if (entries.length !== Object.keys(options.values ?? {}).length) {
    throw Object.assign(new Error('One or more fields are unknown, protected, generated, or not writable.'), { status: 400 });
  }
  if (!entries.length) throw Object.assign(new Error('At least one writable field is required.'), { status: 400 });
  const pk = options.primaryKey ?? {};
  if (Object.keys(pk).length !== primaryKeys.length || primaryKeys.some((key) => !(key in pk))) {
    throw Object.assign(new Error(`All primary-key fields are required: ${primaryKeys.join(', ')}.`), { status: 400 });
  }
  const params: unknown[] = [];
  const setSql = entries.map(([key, value]) => {
    params.push(value);
    return `${quoteIdent(key)} = $${params.length}`;
  });
  const whereSql = primaryKeys.map((key) => {
    params.push(pk[key]);
    return `${quoteIdent(key)} = $${params.length}`;
  });
  const returning = columns.map((column) => quoteIdent(column.name)).join(', ');
  const result = await db.query<Record<string, unknown>>(
    `UPDATE ${quoteIdent(table)} SET ${setSql.join(', ')} WHERE ${whereSql.join(' AND ')} RETURNING ${returning}`,
    params
  );
  if (!result.rows[0]) throw Object.assign(new Error('Row not found.'), { status: 404 });
  return { table, row: redactRowSecrets(result.rows[0]) };
}

export async function deleteDatabaseRecord(
  db: McpDb,
  options: { table: string; primaryKey: Record<string, unknown> }
): Promise<{ table: string; deletedCount: number }> {
  const table = assertValidIdentifier(options.table, 'table');
  const { primaryKeys } = await getMutableColumns(db, table);
  const pk = options.primaryKey ?? {};
  if (Object.keys(pk).length !== primaryKeys.length || primaryKeys.some((key) => !(key in pk))) {
    throw Object.assign(new Error(`All primary-key fields are required: ${primaryKeys.join(', ')}.`), { status: 400 });
  }
  const params: unknown[] = [];
  const whereSql = primaryKeys.map((key) => {
    params.push(pk[key]);
    return `${quoteIdent(key)} = $${params.length}`;
  });
  const result = await db.query(`DELETE FROM ${quoteIdent(table)} WHERE ${whereSql.join(' AND ')}`, params);
  if (result.rowCount === 0) throw Object.assign(new Error('Row not found.'), { status: 404 });
  return { table, deletedCount: result.rowCount };
}

export type DbMaintenanceOp = 'integrity_check' | 'analyze' | 'vacuum' | 'checkpoint';

export async function runDatabaseMaintenance(
  db: McpDb,
  operation: DbMaintenanceOp
): Promise<{ operation: DbMaintenanceOp; ok: boolean; details: Record<string, unknown>; durationMs: number }> {
  const started = Date.now();

  if (db.driver === 'postgres') {
    if (operation === 'integrity_check') {
      const [ping, locks, tables] = await Promise.all([
        db.query<{ ok: number }>('SELECT 1 AS ok'),
        db.query<{ active: number | string }>('SELECT count(*) AS active FROM pg_stat_activity'),
        listDatabaseTables(db)
      ]);
      return {
        operation,
        ok: ping.rows[0]?.ok === 1,
        details: {
          activeConnections: Number(locks.rows[0]?.active ?? 0),
          tablesChecked: tables.length
        },
        durationMs: Date.now() - started
      };
    }
    if (operation === 'analyze') {
      await db.query('ANALYZE');
      return { operation, ok: true, details: { message: 'PostgreSQL ANALYZE completed.' }, durationMs: Date.now() - started };
    }
    if (operation === 'vacuum') {
      await db.query('VACUUM ANALYZE');
      return { operation, ok: true, details: { message: 'PostgreSQL VACUUM ANALYZE completed.' }, durationMs: Date.now() - started };
    }
    await db.query('ANALYZE');
    return {
      operation,
      ok: true,
      details: { message: 'PostgreSQL planner statistics refreshed.' },
      durationMs: Date.now() - started
    };
  }

  // SQLite
  if (operation === 'integrity_check') {
    const [ic, fk] = await Promise.all([
      db.query<{ integrity_check: string }>('PRAGMA integrity_check'),
      db.query<Record<string, unknown>>('PRAGMA foreign_key_check')
    ]);
    const status = String(ic.rows[0]?.integrity_check ?? 'unknown');
    return {
      operation,
      ok: status.toLowerCase() === 'ok' && fk.rows.length === 0,
      details: {
        integrityCheck: status,
        foreignKeyViolations: fk.rows.length
      },
      durationMs: Date.now() - started
    };
  }
  if (operation === 'analyze') {
    await db.query('ANALYZE');
    return { operation, ok: true, details: { message: 'SQLite ANALYZE completed.' }, durationMs: Date.now() - started };
  }
  if (operation === 'checkpoint') {
    const res = await db.query<Record<string, unknown>>('PRAGMA wal_checkpoint(TRUNCATE)');
    return {
      operation,
      ok: true,
      details: { checkpoint: res.rows[0] ?? { status: 'ok' } },
      durationMs: Date.now() - started
    };
  }
  await db.query('PRAGMA wal_checkpoint(TRUNCATE)');
  await db.query('VACUUM');
  return {
    operation: 'vacuum',
    ok: true,
    details: { message: 'SQLite WAL checkpoint & VACUUM completed.' },
    durationMs: Date.now() - started
  };
}

export async function exportDatabaseSnapshot(
  db: McpDb,
  options: { tables?: string[]; maxRowsPerTable?: number } = {}
): Promise<{
  format: 'midad-db-snapshot-v1';
  driver: McpDbDriver;
  exportedAt: string;
  tableCount: number;
  totalRows: number;
  maxRowsPerTable: number;
  checksumSha256: string;
  tables: Record<string, { columns: DbColumnInfo[]; totalRows: number; truncated: boolean; rows: Record<string, unknown>[] }>;
}> {
  const maxRows = Math.min(2000, Math.max(10, Math.floor(options.maxRowsPerTable ?? 500)));
  const catalog = await listCatalogObjects(db);
  const selected = options.tables?.length
    ? catalog.filter((c) => c.tableType === 'table' && options.tables!.includes(c.name))
    : catalog.filter((c) => c.tableType === 'table');

  const tablesOut: Record<
    string,
    { columns: DbColumnInfo[]; totalRows: number; truncated: boolean; rows: Record<string, unknown>[] }
  > = {};
  let totalRows = 0;

  for (const obj of selected) {
    const safeName = assertValidIdentifier(obj.name);
    const [cols, countRes, rowsRes] = await Promise.all([
      getTableColumns(db, safeName),
      db.query<{ c: number | string }>(`SELECT COUNT(*) AS c FROM ${quoteIdent(safeName)}`),
      db.query<Record<string, unknown>>(`SELECT * FROM ${quoteIdent(safeName)} LIMIT $1`, [maxRows])
    ]);
    const count = Number(countRes.rows[0]?.c ?? rowsRes.rows.length);
    const redactedRows = rowsRes.rows.map(redactRowSecrets);
    totalRows += redactedRows.length;
    tablesOut[safeName] = {
      columns: cols,
      totalRows: count,
      truncated: count > maxRows,
      rows: redactedRows
    };
  }

  const exportedAt = new Date().toISOString();
  const checksumSha256 = sha256Hex(JSON.stringify(tablesOut));
  return {
    format: 'midad-db-snapshot-v1',
    driver: db.driver,
    exportedAt,
    tableCount: Object.keys(tablesOut).length,
    totalRows,
    maxRowsPerTable: maxRows,
    checksumSha256,
    tables: tablesOut
  };
}
