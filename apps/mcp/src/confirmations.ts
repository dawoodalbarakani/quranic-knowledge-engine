import { generatePrefixedToken, hashSecret, newId, redactValue } from './crypto.js';
import type { McpDb, McpPrincipal } from './types.js';

const CONFIRMATION_TTL_MS = 15 * 60 * 1000;

export interface ConfirmationPreview {
  summary: string;
  before?: unknown;
  after?: unknown;
  warnings?: string[];
}

export interface ConfirmationRecord {
  id: string;
  actor_user_id: string | null;
  actor_label: string | null;
  client_name: string | null;
  tool_name: string;
  args: Record<string, unknown>;
  preview: ConfirmationPreview;
  status: 'pending' | 'executed' | 'cancelled' | 'expired';
  result: Record<string, unknown> | null;
  expires_at: string;
  resolved_by_user_id: string | null;
  resolved_at: string | null;
  created_at: string;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return (raw as T) ?? fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function createConfirmationChallenge(
  db: McpDb,
  params: {
    principal: McpPrincipal;
    toolName: string;
    args: Record<string, unknown>;
    preview: ConfirmationPreview;
  }
): Promise<{ id: string; confirmationToken: string; expiresAt: string }> {
  const id = newId();
  const confirmationToken = generatePrefixedToken('midad_cfm_', 24);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString();

  await db.query(
    `INSERT INTO qke_mcp_confirmations
     (id, token_sha256, actor_user_id, actor_label, client_name, tool_name, args_json, preview_json, status, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10)`,
    [
      id,
      hashSecret(confirmationToken),
      params.principal.userId,
      params.principal.displayName,
      params.principal.clientName,
      params.toolName,
      JSON.stringify(redactValue(params.args)),
      JSON.stringify(params.preview),
      expiresAt,
      nowIso
    ]
  );

  // Store the executable args separately? Wait: passwords/secrets must NEVER stay in args_json if present.
  // For users_create we keep the validated passwordHash computed beforehand in preview/args, never raw passwords.
  return { id, confirmationToken, expiresAt };
}

export async function createConfirmationChallengeWithArgs(
  db: McpDb,
  params: {
    principal: McpPrincipal;
    toolName: string;
    executionArgs: Record<string, unknown>;
    preview: ConfirmationPreview;
  }
): Promise<{ id: string; confirmationToken: string; expiresAt: string }> {
  const id = newId();
  const confirmationToken = generatePrefixedToken('midad_cfm_', 24);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString();

  await db.query(
    `INSERT INTO qke_mcp_confirmations
     (id, token_sha256, actor_user_id, actor_label, client_name, tool_name, args_json, preview_json, status, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10)`,
    [
      id,
      hashSecret(confirmationToken),
      params.principal.userId,
      params.principal.displayName,
      params.principal.clientName,
      params.toolName,
      JSON.stringify(params.executionArgs),
      JSON.stringify(params.preview),
      expiresAt,
      nowIso
    ]
  );
  return { id, confirmationToken, expiresAt };
}

export async function consumeConfirmationToken(
  db: McpDb,
  token: string,
  expectedToolName: string,
  actorUserId: string
): Promise<{ ok: true; record: ConfirmationRecord } | { ok: false; error: string }> {
  const tokenHash = hashSecret(token.trim());
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM qke_mcp_confirmations WHERE token_sha256 = $1 LIMIT 1`,
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) return { ok: false, error: 'Invalid confirmation token.' };
  if (String(row.tool_name) !== expectedToolName) {
    return { ok: false, error: 'Confirmation token does not match this tool.' };
  }
  if (row.actor_user_id && String(row.actor_user_id) !== actorUserId) {
    return { ok: false, error: 'Confirmation token belongs to another actor.' };
  }
  if (String(row.status) !== 'pending') {
    return { ok: false, error: `Confirmation token is already ${String(row.status)}.` };
  }
  if (String(row.expires_at) <= new Date().toISOString()) {
    await db.query("UPDATE qke_mcp_confirmations SET status = 'expired' WHERE id = $1", [row.id]);
    return { ok: false, error: 'Confirmation token has expired. Run a fresh preview.' };
  }
  return {
    ok: true,
    record: {
      id: String(row.id),
      actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
      actor_label: row.actor_label ? String(row.actor_label) : null,
      client_name: row.client_name ? String(row.client_name) : null,
      tool_name: String(row.tool_name),
      args: parseJson<Record<string, unknown>>(row.args_json, {}),
      preview: parseJson<ConfirmationPreview>(row.preview_json, { summary: '' }),
      status: 'pending',
      result: null,
      expires_at: String(row.expires_at),
      resolved_by_user_id: null,
      resolved_at: null,
      created_at: String(row.created_at)
    }
  };
}

export async function markConfirmationExecuted(
  db: McpDb,
  id: string,
  resolvedByUserId: string,
  result: Record<string, unknown>
): Promise<void> {
  await db.query(
    `UPDATE qke_mcp_confirmations
     SET status = 'executed', result_json = $1, resolved_by_user_id = $2, resolved_at = $3
     WHERE id = $4 AND status = 'pending'`,
    [JSON.stringify(result), resolvedByUserId, new Date().toISOString(), id]
  );
}

export async function cancelConfirmation(db: McpDb, id: string, resolvedByUserId: string): Promise<boolean> {
  const res = await db.query(
    `UPDATE qke_mcp_confirmations
     SET status = 'cancelled', resolved_by_user_id = $1, resolved_at = $2
     WHERE id = $3 AND status = 'pending'`,
    [resolvedByUserId, new Date().toISOString(), id]
  );
  return res.rowCount > 0;
}

export async function getConfirmationById(db: McpDb, id: string): Promise<ConfirmationRecord | null> {
  const res = await db.query<Record<string, unknown>>('SELECT * FROM qke_mcp_confirmations WHERE id = $1 LIMIT 1', [id]);
  const row = res.rows[0];
  if (!row) return null;
  const nowIso = new Date().toISOString();
  let status = String(row.status) as ConfirmationRecord['status'];
  if (status === 'pending' && String(row.expires_at) <= nowIso) {
    status = 'expired';
    await db.query("UPDATE qke_mcp_confirmations SET status = 'expired' WHERE id = $1", [id]);
  }
  return {
    id: String(row.id),
    actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
    actor_label: row.actor_label ? String(row.actor_label) : null,
    client_name: row.client_name ? String(row.client_name) : null,
    tool_name: String(row.tool_name),
    args: parseJson<Record<string, unknown>>(row.args_json, {}),
    preview: parseJson<ConfirmationPreview>(row.preview_json, { summary: '' }),
    status,
    result: row.result_json ? parseJson<Record<string, unknown>>(row.result_json, {}) : null,
    expires_at: String(row.expires_at),
    resolved_by_user_id: row.resolved_by_user_id ? String(row.resolved_by_user_id) : null,
    resolved_at: row.resolved_at ? String(row.resolved_at) : null,
    created_at: String(row.created_at)
  };
}

export async function listConfirmations(
  db: McpDb,
  filter: { status?: string; limit?: number } = {}
): Promise<ConfirmationRecord[]> {
  const limit = Math.min(100, Math.max(1, Math.floor(filter.limit ?? 50)));
  const nowIso = new Date().toISOString();
  await db.query(
    "UPDATE qke_mcp_confirmations SET status = 'expired' WHERE status = 'pending' AND expires_at <= $1",
    [nowIso]
  );

  const params: unknown[] = [];
  let where = '';
  if (filter.status && filter.status !== 'all') {
    params.push(filter.status);
    where = 'WHERE status = $1';
  }
  params.push(limit);

  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM qke_mcp_confirmations ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
    params
  );

  return res.rows.map((row) => ({
    id: String(row.id),
    actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
    actor_label: row.actor_label ? String(row.actor_label) : null,
    client_name: row.client_name ? String(row.client_name) : null,
    tool_name: String(row.tool_name),
    args: redactValue(parseJson<Record<string, unknown>>(row.args_json, {})) as Record<string, unknown>,
    preview: parseJson<ConfirmationPreview>(row.preview_json, { summary: '' }),
    status: String(row.status) as ConfirmationRecord['status'],
    result: row.result_json ? parseJson<Record<string, unknown>>(row.result_json, {}) : null,
    expires_at: String(row.expires_at),
    resolved_by_user_id: row.resolved_by_user_id ? String(row.resolved_by_user_id) : null,
    resolved_at: row.resolved_at ? String(row.resolved_at) : null,
    created_at: String(row.created_at)
  }));
}
