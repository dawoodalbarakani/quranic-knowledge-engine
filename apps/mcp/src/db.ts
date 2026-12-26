import fs from 'node:fs';
import path from 'node:path';
import { Pool, type QueryResultRow } from 'pg';
import type { McpDb, McpDbClient, McpDbDriver, McpQueryResult } from './types.js';

interface SqliteStmt {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

interface SqliteDbHandle {
  exec(sql: string): void;
  prepare(sql: string): SqliteStmt;
  close(): void;
}

function loadSqliteModule(): { DatabaseSync: new (filename: string) => SqliteDbHandle } {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => { DatabaseSync?: new (filename: string) => SqliteDbHandle } | undefined;
  };
  const builtin = proc.getBuiltinModule?.('node:sqlite');
  if (builtin?.DatabaseSync) {
    return builtin as { DatabaseSync: new (filename: string) => SqliteDbHandle };
  }
  throw new Error('Built-in node:sqlite module is unavailable. Node.js 22+ is required.');
}

export function resolveDbDriver(env: NodeJS.ProcessEnv = process.env): McpDbDriver {
  const explicit = env.DATABASE_DRIVER?.trim().toLowerCase();
  if (explicit === 'sqlite') return 'sqlite';
  if (explicit === 'postgres' || explicit === 'postgresql') return 'postgres';
  const url = env.DATABASE_URL?.trim() ?? '';
  if (env.NODE_ENV === 'production' && (url.startsWith('postgres://') || url.startsWith('postgresql://'))) {
    return 'postgres';
  }
  return 'sqlite';
}

export function resolveSqlitePath(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.SQLITE_PATH?.trim();
  const cwd = process.cwd();
  const repoRoot =
    cwd.endsWith(path.join('apps', 'mcp')) || cwd.endsWith(path.join('apps', 'web'))
      ? path.resolve(cwd, '..', '..')
      : cwd;

  if (configured) {
    if (configured === ':memory:' || path.isAbsolute(configured)) {
      return configured;
    }
    if (cwd.endsWith(path.join('apps', 'web'))) {
      return path.resolve(cwd, configured);
    }
    const webScopedCandidate = path.resolve(repoRoot, 'apps', 'web', configured);
    if (fs.existsSync(webScopedCandidate)) {
      return webScopedCandidate;
    }
    return path.resolve(repoRoot, configured);
  }

  const webDefault = path.join(repoRoot, 'apps', 'web', 'data', 'qke-dev.sqlite');
  if (fs.existsSync(webDefault)) {
    return webDefault;
  }
  return path.join(repoRoot, 'data', 'qke-dev.sqlite');
}

function toSqliteParams(sql: string, values: readonly unknown[]): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const converted = sql.replace(/\$(\d+)(::[a-zA-Z0-9_[\]]+)?/g, (_m, idxStr: string) => {
    const raw = values[Number.parseInt(idxStr, 10) - 1];
    if (typeof raw === 'boolean') params.push(raw ? 1 : 0);
    else if (raw instanceof Date) params.push(raw.toISOString());
    else if (raw !== null && raw !== undefined && typeof raw === 'object') params.push(JSON.stringify(raw));
    else params.push(raw ?? null);
    return '?';
  });
  return { sql: converted, params };
}

export const MCP_SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS qke_mcp_api_keys (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  owner_user_id TEXT NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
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
  user_id TEXT NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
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
  user_id TEXT REFERENCES qke_users(id) ON DELETE CASCADE,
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
`;

export function createStandaloneDb(): McpDb {
  const driver = resolveDbDriver();
  if (driver === 'postgres') {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new Error('DATABASE_URL is required when DATABASE_DRIVER=postgres.');
    }
    const pool = new Pool({
      connectionString,
      max: Number(process.env.DB_POOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      application_name: 'qke-mcp-server'
    });
    const adapter: McpDb = {
      driver: 'postgres',
      query: async <T = Record<string, unknown>>(text: string, values: readonly unknown[] = []): Promise<McpQueryResult<T>> => {
        const result = await pool.query<T & QueryResultRow>(text, [...values]);
        return { rows: result.rows as T[], rowCount: result.rowCount ?? result.rows.length };
      },
      connect: async (): Promise<McpDbClient> => {
        const pgClient = await pool.connect();
        return {
          driver: 'postgres',
          query: async <T = Record<string, unknown>>(text: string, values: readonly unknown[] = []) => {
            const result = await pgClient.query<T & QueryResultRow>(text, [...values]);
            return { rows: result.rows as T[], rowCount: result.rowCount ?? result.rows.length };
          },
          release: () => pgClient.release()
        };
      },
      health: async () => {
        const r = await pool.query('SELECT 1 AS ok');
        return r.rows[0]?.ok === 1;
      },
      withTransaction: async <T>(fn: (c: McpDbClient) => Promise<T>): Promise<T> => {
        const client = await adapter.connect();
        try {
          await client.query('BEGIN');
          const res = await fn(client);
          await client.query('COMMIT');
          return res;
        } catch (err) {
          try {
            await client.query('ROLLBACK');
          } catch {
            // ignore rollback error
          }
          throw err;
        } finally {
          client.release();
        }
      }
    };
    return adapter;
  }

  const filePath = resolveSqlitePath();
  if (filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const sqlite = loadSqliteModule();
  const handle = new sqlite.DatabaseSync(filePath);
  handle.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  handle.exec(MCP_SQLITE_SCHEMA);

  const runQuery = async <T = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<McpQueryResult<T>> => {
    const trimmed = text.trim();
    const upper = trimmed.toUpperCase();
    if (upper === 'BEGIN' || upper === 'BEGIN IMMEDIATE' || upper === 'COMMIT' || upper === 'ROLLBACK') {
      handle.exec(trimmed);
      return { rows: [], rowCount: 0 };
    }
    const { sql, params } = toSqliteParams(text, values);
    const stmt = handle.prepare(sql);
    const returnsRows =
      upper.startsWith('SELECT') ||
      upper.startsWith('WITH') ||
      upper.startsWith('PRAGMA') ||
      /\bRETURNING\b/i.test(sql);
    if (returnsRows) {
      const rows = stmt.all(...params) as T[];
      return { rows, rowCount: rows.length };
    }
    const info = stmt.run(...params);
    return { rows: [], rowCount: Number(info.changes ?? 0) };
  };

  const client: McpDbClient = { driver: 'sqlite', query: runQuery, release: () => {} };
  return {
    driver: 'sqlite',
    query: runQuery,
    connect: async () => client,
    health: async () => {
      const r = await runQuery<{ ok: number }>('SELECT 1 AS ok');
      return r.rows[0]?.ok === 1;
    },
    withTransaction: async <T>(fn: (c: McpDbClient) => Promise<T>): Promise<T> => {
      handle.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(client);
        handle.exec('COMMIT');
        return res;
      } catch (err) {
        try {
          handle.exec('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      }
    }
  };
}
