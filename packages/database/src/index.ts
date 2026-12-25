import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Pool, type PoolConfig, type QueryResultRow } from 'pg';

export type DatabaseDriver = 'sqlite' | 'postgres';

export interface DatabaseQueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number;
}

export interface QkeDatabaseClient {
  query<T extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]): Promise<DatabaseQueryResult<T>>;
  release(): void;
}

export interface QkeDatabase {
  readonly driver: DatabaseDriver;
  readonly pool: { connect(): Promise<QkeDatabaseClient>; query: QkeDatabase['query']; end(): Promise<void> };
  query<T extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]): Promise<DatabaseQueryResult<T>>;
  health(): Promise<boolean>;
  close(): Promise<void>;
}

export interface DatabaseConfig extends PoolConfig {
  driver?: DatabaseDriver;
  connectionString?: string;
  sqlitePath?: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}

export function resolveDatabaseDriver(env: NodeJS.ProcessEnv = process.env): DatabaseDriver {
  const explicit = env.DATABASE_DRIVER?.trim().toLowerCase();
  if (explicit === 'sqlite' || explicit === 'postgres' || explicit === 'postgresql') {
    return explicit === 'sqlite' ? 'sqlite' : 'postgres';
  }
  const url = env.DATABASE_URL?.trim() ?? '';
  if (env.NODE_ENV === 'production' && (url.startsWith('postgres://') || url.startsWith('postgresql://'))) {
    return 'postgres';
  }
  return 'sqlite';
}

export function resolveSqlitePath(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.SQLITE_PATH?.trim();
  if (configured) return configured;
  if (env.NODE_ENV === 'test') return ':memory:';
  return path.resolve(process.cwd(), 'data', 'qke.sqlite');
}

function convertPgPlaceholdersToSqlite(sql: string, values: readonly unknown[]): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const converted = sql.replace(/\$(\d+)(::[a-zA-Z0-9_[\]]+)?/g, (_match, rawIndex: string) => {
    const idx = Number.parseInt(rawIndex, 10) - 1;
    const raw = values[idx];
    if (typeof raw === 'boolean') params.push(raw ? 1 : 0);
    else if (raw instanceof Date) params.push(raw.toISOString());
    else if (raw !== null && raw !== undefined && typeof raw === 'object') params.push(JSON.stringify(raw));
    else params.push(raw ?? null);
    return '?';
  });
  return { sql: converted, params };
}

interface SqliteStatementLike {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

const require = createRequire(import.meta.url);

function openSqlite(filePath: string): SqliteDatabaseLike {
  if (filePath !== ':memory:') {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
  }
  const sqliteModule = require('node:sqlite') as { DatabaseSync: new (filename: string) => SqliteDatabaseLike };
  const db = new sqliteModule.DatabaseSync(filePath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (filePath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

/** SQLite-backed database adapter using Node.js 22 built-in node:sqlite. */
export class SqliteDatabase implements QkeDatabase {
  readonly driver: DatabaseDriver = 'sqlite';
  readonly db: SqliteDatabaseLike;
  readonly filePath: string;
  readonly pool: QkeDatabase['pool'];

  constructor(filePath = ':memory:') {
    this.filePath = filePath;
    this.db = openSqlite(filePath);
    this.pool = {
      connect: async () => ({
        query: <T extends QueryResultRow = QueryResultRow>(text: string, values: readonly unknown[] = []) =>
          this.query<T>(text, values),
        release: () => {}
      }),
      query: <T extends QueryResultRow = QueryResultRow>(text: string, values: readonly unknown[] = []) =>
        this.query<T>(text, values),
      end: async () => this.close()
    };
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<DatabaseQueryResult<T>> {
    const trimmed = text.trim();
    const upper = trimmed.toUpperCase();
    if (upper === 'BEGIN' || upper === 'BEGIN IMMEDIATE' || upper === 'COMMIT' || upper === 'ROLLBACK') {
      this.db.exec(trimmed);
      return { rows: [], rowCount: 0 };
    }
    const { sql, params } = convertPgPlaceholdersToSqlite(text, values);
    const stmt = this.db.prepare(sql);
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
  }

  async health(): Promise<boolean> {
    const result = await this.query<{ ok: number }>('SELECT 1 AS ok');
    return result.rows[0]?.ok === 1;
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

/** PostgreSQL infrastructure adapter with safe mock fallback when unconfigured. */
export class PostgresDatabase implements QkeDatabase {
  readonly driver: DatabaseDriver = 'postgres';
  readonly pool: Pool;
  private readonly isMock: boolean;

  constructor(config: DatabaseConfig) {
    if (!config.connectionString) {
      console.warn('[qke-db] DATABASE_URL not set — mock active');
      this.isMock = true;
      this.pool = {
        query: async () => ({ rows: [], rowCount: 0, command: '', oid: 0, fields: [] }),
        connect: async () => ({
          query: async () => ({ rows: [], rowCount: 0, command: '', oid: 0, fields: [] }),
          release: () => {}
        }),
        end: async () => {},
        on: () => this.pool
      } as unknown as Pool;
      return;
    }
    try {
      this.pool = new Pool({
        ...config,
        max: config.max ?? 15,
        idleTimeoutMillis: config.idleTimeoutMillis ?? 30_000,
        connectionTimeoutMillis: config.connectionTimeoutMillis ?? 5_000,
        application_name: 'qke-api'
      });
      this.isMock = false;
      this.pool.on('error', (error) => {
        // Do not log connection strings, query values, or Quran content.
        process.stderr.write(`[qke-db] idle client error: ${error.name}\n`);
      });
    } catch {
      console.warn('[qke-db] DB not connected — mock active');
      this.isMock = true;
      this.pool = {
        query: async () => ({ rows: [], rowCount: 0, command: '', oid: 0, fields: [] }),
        connect: async () => ({
          query: async () => ({ rows: [], rowCount: 0, command: '', oid: 0, fields: [] }),
          release: () => {}
        }),
        end: async () => {},
        on: () => this.pool
      } as unknown as Pool;
    }
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<DatabaseQueryResult<T>> {
    const result = await this.pool.query<T>(text, [...values]);
    return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
  }

  async health(): Promise<boolean> {
    if (this.isMock) return false;
    const result = await this.pool.query('SELECT 1 AS ok');
    return result.rows[0]?.ok === 1;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function createDatabase(config: DatabaseConfig = {}, env: NodeJS.ProcessEnv = process.env): QkeDatabase {
  const driver = config.driver ?? resolveDatabaseDriver(env);
  if (driver === 'sqlite') {
    return new SqliteDatabase(config.sqlitePath ?? resolveSqlitePath(env));
  }
  return new PostgresDatabase({
    ...config,
    connectionString: config.connectionString ?? env.DATABASE_URL ?? '',
    max: config.max ?? Number(env.DB_POOL_MAX ?? 15)
  });
}
