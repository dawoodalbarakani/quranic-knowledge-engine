import { Pool, type PoolConfig, type QueryResult, type QueryResultRow } from 'pg';

export interface DatabaseConfig extends PoolConfig {
  connectionString: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}

/** PostgreSQL-only infrastructure adapter. Domain/application layers depend on this port, not pg. */
export class PostgresDatabase {
  readonly pool: Pool;
  private readonly isMock: boolean;
  constructor(config: DatabaseConfig) {
    if (!config.connectionString) {
      console.warn('[qke-db] DATABASE_URL not set — mock active');
      this.isMock = true;
      this.pool = {
        query: async () => ({ rows: [], rowCount: 0, command: '', oid: 0, fields: [] }),
        connect: async () => ({ query: async () => ({ rows: [], rowCount: 0, command: '', oid: 0, fields: [] }), release: () => {} }),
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
        connect: async () => ({ query: async () => ({ rows: [], rowCount: 0, command: '', oid: 0, fields: [] }), release: () => {} }),
        end: async () => {},
        on: () => this.pool
      } as unknown as Pool;
    }
  }
  query<T extends QueryResultRow = QueryResultRow>(text: string, values: readonly unknown[] = []): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, [...values]);
  }
  async health(): Promise<boolean> {
    if (this.isMock) return false;
    const result = await this.pool.query('SELECT 1 AS ok');
    return result.rows[0]?.ok === 1;
  }
  async close(): Promise<void> { await this.pool.end(); }
}
