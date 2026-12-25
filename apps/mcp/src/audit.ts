import { newId, redactValue } from './crypto.js';
import type { McpAuthMethod, McpDb } from './types.js';

export type AuditOutcome = 'ok' | 'denied' | 'dry_run' | 'error';

export interface AuditEntryInput {
  actorUserId?: string | null;
  actorLabel?: string | null;
  authMethod: McpAuthMethod | 'anonymous' | 'web_session';
  clientName?: string | null;
  toolName: string;
  actionKind?: string;
  scopes?: string[];
  inputSummary?: Record<string, unknown>;
  outcome: AuditOutcome;
  errorMessage?: string | null;
  durationMs?: number;
}

export async function recordAuditLog(db: McpDb, entry: AuditEntryInput): Promise<void> {
  try {
    await db.query(
      `INSERT INTO qke_mcp_audit_logs
       (id, actor_user_id, actor_label, auth_method, client_name, tool_name, action_kind,
        scopes_json, input_summary_json, outcome, error_message, duration_ms, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        newId(),
        entry.actorUserId ?? null,
        entry.actorLabel ? entry.actorLabel.slice(0, 160) : null,
        entry.authMethod,
        entry.clientName ? entry.clientName.slice(0, 160) : null,
        entry.toolName.slice(0, 120),
        entry.actionKind ?? 'tool_call',
        JSON.stringify(entry.scopes ?? []),
        JSON.stringify(redactValue(entry.inputSummary ?? {})),
        entry.outcome,
        entry.errorMessage ? entry.errorMessage.slice(0, 500) : null,
        Math.max(0, Math.round(entry.durationMs ?? 0)),
        new Date().toISOString()
      ]
    );
  } catch {
    // Audit logging must not crash callers if a transient DB error happens during logging.
  }
}

export interface AuditLogFilter {
  toolName?: string;
  outcome?: string;
  authMethod?: string;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface AuditLogRecord {
  id: string;
  actor_user_id: string | null;
  actor_label: string | null;
  auth_method: string;
  client_name: string | null;
  tool_name: string;
  action_kind: string;
  scopes: string[];
  input_summary: Record<string, unknown>;
  outcome: AuditOutcome;
  error_message: string | null;
  duration_ms: number;
  created_at: string;
}

export async function queryAuditLogs(db: McpDb, filter: AuditLogFilter = {}): Promise<{
  total: number;
  limit: number;
  offset: number;
  logs: AuditLogRecord[];
}> {
  const limit = Math.min(200, Math.max(1, Math.floor(filter.limit ?? 50)));
  const offset = Math.max(0, Math.floor(filter.offset ?? 0));
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filter.toolName?.trim()) {
    params.push(filter.toolName.trim());
    clauses.push(`tool_name = $${params.length}`);
  }
  if (filter.outcome?.trim()) {
    params.push(filter.outcome.trim());
    clauses.push(`outcome = $${params.length}`);
  }
  if (filter.authMethod?.trim()) {
    params.push(filter.authMethod.trim());
    clauses.push(`auth_method = $${params.length}`);
  }
  if (filter.query?.trim()) {
    const escaped = filter.query.trim().replace(/[\\%_]/g, '\\$&');
    params.push(`%${escaped}%`);
    const p = `$${params.length}`;
    clauses.push(
      db.driver === 'postgres'
        ? `(tool_name ILIKE ${p} ESCAPE '\\' OR COALESCE(actor_label, '') ILIKE ${p} ESCAPE '\\' OR COALESCE(client_name, '') ILIKE ${p} ESCAPE '\\' OR COALESCE(error_message, '') ILIKE ${p} ESCAPE '\\')`
        : `(LOWER(tool_name) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(COALESCE(actor_label, '')) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(COALESCE(client_name, '')) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(COALESCE(error_message, '')) LIKE LOWER(${p}) ESCAPE '\\')`
    );
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const countRes = await db.query<{ c: number | string }>(
    `SELECT COUNT(*) AS c FROM qke_mcp_audit_logs ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.c ?? 0);

  const listParams = [...params, limit, offset];
  const rowsRes = await db.query<{
    id: string;
    actor_user_id: string | null;
    actor_label: string | null;
    auth_method: string;
    client_name: string | null;
    tool_name: string;
    action_kind: string;
    scopes_json: unknown;
    input_summary_json: unknown;
    outcome: AuditOutcome;
    error_message: string | null;
    duration_ms: number | string | null;
    created_at: string;
  }>(
    `SELECT id, actor_user_id, actor_label, auth_method, client_name, tool_name,
            action_kind, scopes_json, input_summary_json, outcome, error_message,
            duration_ms, created_at
     FROM qke_mcp_audit_logs
     ${where}
     ORDER BY created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  const logs: AuditLogRecord[] = rowsRes.rows.map((row) => ({
    id: String(row.id),
    actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
    actor_label: row.actor_label ? String(row.actor_label) : null,
    auth_method: String(row.auth_method),
    client_name: row.client_name ? String(row.client_name) : null,
    tool_name: String(row.tool_name),
    action_kind: String(row.action_kind),
    scopes: safeJsonParse<string[]>(row.scopes_json, []),
    input_summary: safeJsonParse<Record<string, unknown>>(row.input_summary_json, {}),
    outcome: row.outcome,
    error_message: row.error_message ? String(row.error_message) : null,
    duration_ms: Number(row.duration_ms ?? 0),
    created_at: String(row.created_at)
  }));

  return { total, limit, offset, logs };
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return (raw as T) ?? fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const globalRate = globalThis as unknown as {
  __qkeMcpRateBuckets?: Map<string, number[]>;
};

export function checkRateLimit(bucketKey: string, maxPerMinute: number): { allowed: boolean; retryAfterSec: number } {
  const limit = Math.max(1, Math.min(1000, Math.floor(maxPerMinute || 60)));
  const now = Date.now();
  const windowStart = now - 60_000;
  const buckets = (globalRate.__qkeMcpRateBuckets ??= new Map());

  if (buckets.size > 5000) {
    for (const [k, ts] of buckets.entries()) {
      const kept = ts.filter((t: number) => t > windowStart);
      if (kept.length === 0) buckets.delete(k);
      else buckets.set(k, kept);
    }
  }

  const hits = (buckets.get(bucketKey) ?? []).filter((t: number) => t > windowStart);
  if (hits.length >= limit) {
    const oldest = hits[0] ?? now;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000)) };
  }
  hits.push(now);
  buckets.set(bucketKey, hits);
  return { allowed: true, retryAfterSec: 0 };
}
