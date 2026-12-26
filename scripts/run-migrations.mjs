import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'database', 'migrations');

async function waitForDatabase(pool, maxAttempts = 20) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      const delayMs = Math.min(4000, attempt * 500);
      console.log(`[migrations] Waiting for PostgreSQL (${attempt}/${maxAttempts})...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

async function main() {
  const driver = (process.env.DATABASE_DRIVER || '').trim().toLowerCase();
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const isPostgres =
    driver === 'postgres' ||
    driver === 'postgresql' ||
    (driver === '' && (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://')));

  if (!isPostgres) {
    console.log('[migrations] Skipping PostgreSQL migrations (SQLite auto-initializes on boot).');
    return;
  }
  if (!dbUrl) {
    throw new Error('DATABASE_URL is required to run PostgreSQL migrations.');
  }
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
  }

  const pool = new Pool({
    connectionString: dbUrl,
    max: 3,
    connectionTimeoutMillis: 5000,
    application_name: 'qke-migrator'
  });

  try {
    await waitForDatabase(pool);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS qke_schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const appliedRes = await pool.query('SELECT version FROM qke_schema_migrations');
    const applied = new Set(appliedRes.rows.map((r) => String(r.version)));

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    for (const file of files) {
      const versionKey = file.replace(/\.sql$/, '');
      if (applied.has(versionKey) || applied.has(file)) {
        continue;
      }

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').trim();
      if (!sql) continue;

      const hasTransactionBlock = /\bBEGIN\b/i.test(sql) && /\bCOMMIT\b/i.test(sql);
      const client = await pool.connect();
      try {
        console.log(`[migrations] Applying ${file}...`);
        if (!hasTransactionBlock) await client.query('BEGIN');
        await client.query(sql);
        await client.query(
          'INSERT INTO qke_schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
          [versionKey]
        );
        if (!hasTransactionBlock) await client.query('COMMIT');
        console.log(`[migrations] Applied ${versionKey}.`);
      } catch (err) {
        if (!hasTransactionBlock) {
          await client.query('ROLLBACK').catch(() => {});
        }
        throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        client.release();
      }
    }

    console.log('[migrations] Database schema is up to date.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[migrations] Fatal error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
