import {
  createDatabaseRow,
  deleteDatabaseRow,
  deleteDatabaseRecord,
  getDatabaseOverview,
  inspectDatabaseTable,
  listDatabaseTables,
  runDatabaseMaintenance,
  runSafeDatabaseQuery,
  updateDatabaseRow,
  validateDatabaseSqlQuery,
  type DbMaintenanceOp
} from './database-ops.js';
import type { McpToolDefinition } from './types.js';

function strArg(args: Record<string, unknown>, key: string): string {
  return typeof args[key] === 'string' ? args[key].trim() : '';
}

function numArg(args: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const n = Number(args[key]);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export const DATABASE_ADMIN_TOOLS: McpToolDefinition[] = [
  {
    name: 'db_overview',
    title: 'Database Overview & Health',
    titleAr: 'ملخص وصحة قاعدة البيانات',
    description:
      'Inspect database driver, engine version, storage size, migration history, and per-table row/index counts.',
    domain: 'database',
    requiredScope: 'db:read',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: async (_args, ctx) => {
      const overview = await getDatabaseOverview(ctx.db);
      return {
        text: `Database ${overview.driver} (${overview.engineVersion}): ${overview.tableCount} tables, ${overview.totalRows} total rows.`,
        data: { overview }
      };
    }
  },
  {
    name: 'db_list_tables',
    title: 'List Database Tables',
    titleAr: 'عرض جداول قاعدة البيانات',
    description: 'List all tables and views with column counts, index counts, row estimates, and immutability flags.',
    domain: 'database',
    requiredScope: 'db:read',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: async (_args, ctx) => {
      const tables = await listDatabaseTables(ctx.db);
      return {
        text: `Listed ${tables.length} database table(s)/view(s).`,
        data: { driver: ctx.db.driver, tables }
      };
    }
  },
  {
    name: 'db_inspect_table',
    title: 'Inspect Table Schema & Rows',
    titleAr: 'فحص هيكل الجدول والصفوف',
    description:
      'Inspect columns, primary keys, indexes, foreign keys, and paginated rows (secret hashes automatically redacted).',
    domain: 'database',
    requiredScope: 'db:read',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string', description: 'Exact table or view name.' },
        page: { type: 'integer', minimum: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 100 },
        search: { type: 'string' },
        sortBy: { type: 'string' },
        sortDir: { type: 'string', enum: ['ASC', 'DESC'] }
      },
      required: ['table']
    },
    execute: async (args, ctx) => {
      const inspection = await inspectDatabaseTable(ctx.db, strArg(args, 'table'), {
        page: numArg(args, 'page', 1, 1, 100_000),
        pageSize: numArg(args, 'pageSize', 25, 1, 100),
        search: strArg(args, 'search') || undefined,
        sortBy: strArg(args, 'sortBy') || undefined,
        sortDir: strArg(args, 'sortDir').toUpperCase() === 'DESC' ? 'DESC' : 'ASC'
      });
      return {
        text: `Table "${inspection.table}": ${inspection.columns.length} columns, ${inspection.totalRows} total row(s).`,
        data: { inspection }
      };
    }
  },
  {
    name: 'db_query_readonly',
    title: 'Run Read-Only SQL Query',
    titleAr: 'تنفيذ استعلام SQL للقراءة فقط',
    description:
      'Execute a single validated SELECT / WITH / EXPLAIN query with secret hash redaction and bounded row output.',
    domain: 'database',
    requiredScope: 'db:read',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        sql: { type: 'string', description: 'Single read-only SELECT/WITH/EXPLAIN statement.' },
        maxRows: { type: 'integer', minimum: 1, maximum: 500 }
      },
      required: ['sql']
    },
    execute: async (args, ctx) => {
      const result = await runSafeDatabaseQuery(ctx.db, {
        sql: strArg(args, 'sql'),
        mode: 'read',
        maxRows: numArg(args, 'maxRows', 100, 1, 500)
      });
      return {
        text: `Query returned ${result.totalReturned} row(s) in ${result.durationMs}ms${result.truncated ? ' (truncated)' : ''}.`,
        data: { result }
      };
    }
  },
  {
    name: 'db_execute_write',
    title: 'Execute Guarded Database Write',
    titleAr: 'تنفيذ تعديل محمي على قاعدة البيانات',
    description:
      'Run a guarded INSERT, UPDATE (with WHERE), DELETE (with WHERE), or primary-key row deletion (requires two-step confirmation). Immutable audit tables cannot be modified.',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: {
        sql: { type: 'string', description: 'Single guarded INSERT/UPDATE/DELETE statement with WHERE clause.' },
        deleteRow: {
          type: 'object',
          properties: {
            table: { type: 'string' },
            primaryKeyColumn: { type: 'string' },
            primaryKeyValue: { type: ['string', 'number'] }
          },
          required: ['table', 'primaryKeyColumn', 'primaryKeyValue']
        }
      }
    },
    buildPreview: async (args) => {
      const del = args.deleteRow as Record<string, unknown> | undefined;
      if (del && typeof del === 'object') {
        return {
          summary: `Delete row from "${String(del.table ?? '')}" where ${String(del.primaryKeyColumn ?? '')} = ${String(del.primaryKeyValue ?? '')}.`,
          after: { action: 'delete_row', ...del },
          warnings: ['Row deletion is permanent once confirmed.']
        };
      }
      const sql = strArg(args, 'sql');
      const check = validateDatabaseSqlQuery(sql, 'write');
      if (!check.ok) {
        throw Object.assign(new Error(check.reason || 'SQL statement rejected.'), { status: 400 });
      }
      return {
        summary: `Execute guarded ${check.statementKind} statement against database.`,
        after: { statementKind: check.statementKind, sql: check.normalizedSql },
        warnings: ['Mutates database rows directly once confirmed.']
      };
    },
    execute: async (args, ctx) => {
      const del = args.deleteRow as Record<string, unknown> | undefined;
      if (del && typeof del === 'object') {
        const res = await deleteDatabaseRow(ctx.db, {
          table: String(del.table ?? ''),
          primaryKeyColumn: String(del.primaryKeyColumn ?? ''),
          primaryKeyValue:
            typeof del.primaryKeyValue === 'number' ? del.primaryKeyValue : String(del.primaryKeyValue ?? '')
        });
        return {
          text: `Deleted ${res.deletedCount} row(s) from "${res.table}".`,
          data: { deleted: res }
        };
      }
      const result = await runSafeDatabaseQuery(ctx.db, {
        sql: strArg(args, 'sql'),
        mode: 'write'
      });
      return {
        text: `Executed ${result.statementKind}: ${result.rowCount} row(s) affected in ${result.durationMs}ms.`,
        data: { result }
      };
    }
  },
  {
    name: 'db_create_row',
    title: 'Create Database Record',
    titleAr: 'إنشاء سجل في قاعدة البيانات',
    description: 'Create one record in a mutable application table. Table and field names are validated against the live schema; secret and immutable system tables are protected. Requires two-step confirmation.',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        values: { type: 'object', additionalProperties: true }
      },
      required: ['table', 'values']
    },
    buildPreview: async (args) => ({
      summary: `Create one record in table "${strArg(args, 'table')}".`,
      after: { table: strArg(args, 'table'), fieldNames: Object.keys(args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) },
      warnings: ['The database validates required fields and foreign-key constraints.']
    }),
    execute: async (args, ctx) => {
      const result = await createDatabaseRow(ctx.db, {
        table: strArg(args, 'table'),
        values: (args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) as Record<string, unknown>
      });
      return { text: `Created one record in "${result.table}".`, data: { created: result } };
    }
  },
  {
    name: 'db_update_row',
    title: 'Update Database Record',
    titleAr: 'تحديث سجل في قاعدة البيانات',
    description: 'Update one record by its complete primary key in a mutable application table. Secret, primary-key, and immutable system fields are protected. Requires two-step confirmation.',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        primaryKey: { type: 'object', additionalProperties: true },
        values: { type: 'object', additionalProperties: true }
      },
      required: ['table', 'primaryKey', 'values']
    },
    buildPreview: async (args) => ({
      summary: `Update one record in "${strArg(args, 'table')}" using its primary key.`,
      before: { primaryKey: args.primaryKey },
      after: { table: strArg(args, 'table'), fieldNames: Object.keys(args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) },
      warnings: ['Only non-primary-key, non-secret fields can be changed.']
    }),
    execute: async (args, ctx) => {
      const result = await updateDatabaseRow(ctx.db, {
        table: strArg(args, 'table'),
        primaryKey: (args.primaryKey && typeof args.primaryKey === 'object' && !Array.isArray(args.primaryKey) ? args.primaryKey : {}) as Record<string, unknown>,
        values: (args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) as Record<string, unknown>
      });
      return { text: `Updated one record in "${result.table}".`, data: { updated: result } };
    }
  },
  {
    name: 'db_delete_record',
    title: 'Delete Database Record',
    titleAr: 'حذف سجل من قاعدة البيانات',
    description: 'Delete one record by its complete primary key from a mutable application table. Immutable system, Quran seed, audit, and credential tables are protected. Requires two-step confirmation.',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: { table: { type: 'string' }, primaryKey: { type: 'object', additionalProperties: true } },
      required: ['table', 'primaryKey']
    },
    buildPreview: async (args) => ({
      summary: `Permanently delete one record from "${strArg(args, 'table')}".`,
      before: { primaryKey: args.primaryKey },
      warnings: ['Deletion is permanent and may be rejected by foreign-key constraints.']
    }),
    execute: async (args, ctx) => {
      const result = await deleteDatabaseRecord(ctx.db, {
        table: strArg(args, 'table'),
        primaryKey: (args.primaryKey && typeof args.primaryKey === 'object' && !Array.isArray(args.primaryKey) ? args.primaryKey : {}) as Record<string, unknown>
      });
      return { text: `Deleted ${result.deletedCount} record from "${result.table}".`, data: { deleted: result } };
    }
  },
  {
    name: 'db_create_row',
    title: 'Create Database Record',
    titleAr: 'إنشاء سجل في قاعدة البيانات',
    description: 'Create one record in a mutable application table. Table and field names are validated against the live schema; secret and immutable system tables are protected. Requires two-step confirmation.',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        values: { type: 'object', additionalProperties: true }
      },
      required: ['table', 'values']
    },
    buildPreview: async (args) => ({
      summary: `Create one record in table "${strArg(args, 'table')}".`,
      after: { table: strArg(args, 'table'), fieldNames: Object.keys(args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) },
      warnings: ['The database validates required fields and foreign-key constraints.']
    }),
    execute: async (args, ctx) => {
      const result = await createDatabaseRow(ctx.db, {
        table: strArg(args, 'table'),
        values: (args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) as Record<string, unknown>
      });
      return { text: `Created one record in "${result.table}".`, data: { created: result } };
    }
  },
  {
    name: 'db_update_row',
    title: 'Update Database Record',
    titleAr: 'تحديث سجل في قاعدة البيانات',
    description: 'Update one record by its complete primary key in a mutable application table. Secret, primary-key, and immutable system fields are protected. Requires two-step confirmation.',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        primaryKey: { type: 'object', additionalProperties: true },
        values: { type: 'object', additionalProperties: true }
      },
      required: ['table', 'primaryKey', 'values']
    },
    buildPreview: async (args) => ({
      summary: `Update one record in "${strArg(args, 'table')}" using its primary key.`,
      before: { primaryKey: args.primaryKey },
      after: { table: strArg(args, 'table'), fieldNames: Object.keys(args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) },
      warnings: ['Only non-primary-key, non-secret fields can be changed.']
    }),
    execute: async (args, ctx) => {
      const result = await updateDatabaseRow(ctx.db, {
        table: strArg(args, 'table'),
        primaryKey: (args.primaryKey && typeof args.primaryKey === 'object' && !Array.isArray(args.primaryKey) ? args.primaryKey : {}) as Record<string, unknown>,
        values: (args.values && typeof args.values === 'object' && !Array.isArray(args.values) ? args.values : {}) as Record<string, unknown>
      });
      return { text: `Updated one record in "${result.table}".`, data: { updated: result } };
    }
  },
  {
    name: 'db_delete_record',
    title: 'Delete Database Record',
    titleAr: 'حذف سجل من قاعدة البيانات',
    description: 'Delete one record by its complete primary key from a mutable application table. Immutable system, Quran seed, audit, and credential tables are protected. Requires two-step confirmation.',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    inputSchema: {
      type: 'object',
      properties: { table: { type: 'string' }, primaryKey: { type: 'object', additionalProperties: true } },
      required: ['table', 'primaryKey']
    },
    buildPreview: async (args) => ({
      summary: `Permanently delete one record from "${strArg(args, 'table')}".`,
      before: { primaryKey: args.primaryKey },
      warnings: ['Deletion is permanent and may be rejected by foreign-key constraints.']
    }),
    execute: async (args, ctx) => {
      const result = await deleteDatabaseRecord(ctx.db, {
        table: strArg(args, 'table'),
        primaryKey: (args.primaryKey && typeof args.primaryKey === 'object' && !Array.isArray(args.primaryKey) ? args.primaryKey : {}) as Record<string, unknown>
      });
      return { text: `Deleted ${result.deletedCount} record from "${result.table}".`, data: { deleted: result } };
    }
  },
  {
    name: 'db_maintenance',
    title: 'Database Maintenance & Diagnostics',
    titleAr: 'صيانة وفحص سلامة قاعدة البيانات',
    description:
      'Run integrity checks, ANALYZE statistics refresh, WAL checkpoint, or VACUUM maintenance (requires two-step confirmation).',
    domain: 'database',
    requiredScope: 'db:admin',
    defaultRequiresConfirmation: true,
    inputSchema: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          enum: ['integrity_check', 'analyze', 'checkpoint', 'vacuum']
        }
      },
      required: ['operation']
    },
    buildPreview: async (args, ctx) => {
      const op = strArg(args, 'operation') || 'integrity_check';
      return {
        summary: `Run "${op}" maintenance on ${ctx.db.driver} database.`,
        after: { driver: ctx.db.driver, operation: op }
      };
    },
    execute: async (args, ctx) => {
      const op = (strArg(args, 'operation') || 'integrity_check') as DbMaintenanceOp;
      const out = await runDatabaseMaintenance(ctx.db, op);
      return {
        text: `Database maintenance "${out.operation}" ${out.ok ? 'succeeded' : 'reported issues'} in ${out.durationMs}ms.`,
        data: { maintenance: out }
      };
    }
  }
];
