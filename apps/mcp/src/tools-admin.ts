import { queryAuditLogs } from './audit.js';
import { createApiKey, listApiKeys, updateApiKeyStatus } from './auth.js';
import { cancelConfirmation, getConfirmationById, listConfirmations } from './confirmations.js';
import { hashPassword, newId } from './crypto.js';
import { createOAuthClient, listOAuthClients, rotateOAuthClientSecret, updateOAuthClient } from './oauth.js';
import {
  ALL_MCP_SCOPES,
  normalizeScopes,
  type McpDb,
  type McpToolDefinition,
  type McpToolPolicy
} from './types.js';
import { WIDGET_URIS } from './widgets.js';

function strArg(args: Record<string, unknown>, key: string): string {
  return typeof args[key] === 'string' ? args[key].trim() : '';
}

function numArg(args: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const n = Number(args[key]);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export interface AdminToolDeps {
  getAllTools: () => McpToolDefinition[];
  getToolPolicies: (db: McpDb) => Promise<Map<string, McpToolPolicy>>;
  updateToolPolicy: (
    db: McpDb,
    toolName: string,
    patch: { enabled?: boolean; requiresConfirmation?: boolean; rateLimitPerMin?: number },
    updatedByUserId: string
  ) => Promise<McpToolPolicy>;
  executeConfirmedRecord: (
    db: McpDb,
    confirmationId: string,
    resolverUserId: string,
    publicBaseUrl: string
  ) => Promise<Record<string, unknown>>;
}

export function buildAdminTools(deps: AdminToolDeps): McpToolDefinition[] {
  return [
    {
      name: 'users_list',
      title: 'List Users & Roles',
      titleAr: 'عرض المستخدمين والأدوار',
      description: 'List reviewer and administrator accounts, their statuses, and assigned roles.',
      domain: 'admin',
      requiredScope: 'users:manage',
      readOnly: true,
      inputSchema: { type: 'object', properties: {} },
      execute: async (_args, ctx) => {
        const res = await ctx.db.query<Record<string, unknown>>(
          `SELECT u.id, u.email, u.display_name, u.status, u.last_login_at, u.created_at, r.role_key
           FROM qke_users u
           LEFT JOIN qke_user_roles ur ON ur.user_id = u.id
           LEFT JOIN qke_roles r ON r.id = ur.role_id
           ORDER BY u.created_at DESC`
        );
        const byId = new Map<string, Record<string, unknown>>();
        for (const row of res.rows) {
          const id = String(row.id);
          const existing = byId.get(id);
          const role = row.role_key ? String(row.role_key) : null;
          if (!existing) {
            byId.set(id, {
              id,
              email: row.email,
              display_name: row.display_name,
              status: row.status,
              last_login_at: row.last_login_at,
              created_at: row.created_at,
              roles: role ? [role] : []
            });
          } else if (role) {
            const roles = existing.roles as string[];
            if (!roles.includes(role)) roles.push(role);
          }
        }
        const users = [...byId.values()];
        return {
          text: `Returned ${users.length} user account(s).`,
          data: { users }
        };
      }
    },
    {
      name: 'users_create',
      title: 'Create User Account',
      titleAr: 'إنشاء حساب مستخدم',
      description: 'Create a new reviewer or administrator account with role assignment (requires confirmation).',
      domain: 'admin',
      requiredScope: 'users:manage',
      defaultRequiresConfirmation: true,
      outputTemplate: WIDGET_URIS.adminConsole,
      inputSchema: {
        type: 'object',
        properties: {
          email: { type: 'string' },
          displayName: { type: 'string' },
          password: { type: 'string', minLength: 12 },
          roleKey: { type: 'string', enum: ['qke_reviewer', 'qke_senior_reviewer', 'qke_administrator'] }
        },
        required: ['email', 'displayName', 'password', 'roleKey']
      },
      buildPreview: async (args) => ({
        summary: `Create user "${strArg(args, 'email').toLowerCase()}" with role ${strArg(args, 'roleKey')}.`,
        before: null,
        after: {
          email: strArg(args, 'email').toLowerCase(),
          displayName: strArg(args, 'displayName'),
          roleKey: strArg(args, 'roleKey')
        }
      }),
      execute: async (args, ctx) => {
        const email = strArg(args, 'email').toLowerCase();
        const displayName = strArg(args, 'displayName');
        const password = strArg(args, 'password');
        const preHashed = strArg(args, 'passwordHash');
        const roleKey = strArg(args, 'roleKey');
        if (!email.includes('@')) throw new Error('Valid email is required.');
        if (displayName.length < 2) throw new Error('displayName must be at least 2 chars.');
        if (!preHashed && password.length < 12) throw new Error('Password must be at least 12 characters.');
        if (!['qke_reviewer', 'qke_senior_reviewer', 'qke_administrator'].includes(roleKey)) {
          throw new Error('Invalid roleKey.');
        }
        const passwordHash = preHashed.startsWith('scrypt$') ? preHashed : await hashPassword(password);
        const userId = newId();
        await ctx.db.withTransaction(async (client) => {
          await client.query(
            `INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at)
             VALUES ($1,$2,$3,$4,'active',$5)`,
            [userId, email, displayName.slice(0, 120), passwordHash, new Date().toISOString()]
          );
          const roleRes = await client.query<{ id: string }>('SELECT id FROM qke_roles WHERE role_key = $1', [roleKey]);
          if (roleRes.rows[0]?.id) {
            await client.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [userId, roleRes.rows[0].id]);
          }
        });
        return {
          text: `Created user ${email} (${roleKey}).`,
          data: { id: userId, email, displayName, roleKey, status: 'active' }
        };
      }
    },
    {
      name: 'users_update_status_or_roles',
      title: 'Update User Status or Role',
      titleAr: 'تعديل حالة المستخدم أو دوره',
      description: 'Enable/disable a user or change their role while preserving at least one active administrator (requires confirmation).',
      domain: 'admin',
      requiredScope: 'users:manage',
      defaultRequiresConfirmation: true,
      outputTemplate: WIDGET_URIS.adminConsole,
      inputSchema: {
        type: 'object',
        properties: {
          userId: { type: 'string' },
          status: { type: 'string', enum: ['active', 'disabled'] },
          roleKey: { type: 'string', enum: ['qke_reviewer', 'qke_senior_reviewer', 'qke_administrator'] }
        },
        required: ['userId']
      },
      buildPreview: async (args, ctx) => {
        const res = await ctx.db.query<Record<string, unknown>>(
          'SELECT id, email, display_name, status FROM qke_users WHERE id = $1 LIMIT 1',
          [strArg(args, 'userId')]
        );
        const row = res.rows[0];
        if (!row) throw new Error('User not found.');
        return {
          summary: `Update account ${String(row.email)} (${strArg(args, 'status') || 'unchanged status'}, role: ${strArg(args, 'roleKey') || 'unchanged'}).`,
          before: row,
          after: {
            status: strArg(args, 'status') || row.status,
            roleKey: strArg(args, 'roleKey') || undefined
          }
        };
      },
      execute: async (args, ctx) => {
        const userId = strArg(args, 'userId');
        const nextStatus = strArg(args, 'status');
        const nextRole = strArg(args, 'roleKey');
        await ctx.db.withTransaction(async (client) => {
          const userRes = await client.query<{ id: string; status: string }>(
            'SELECT id, status FROM qke_users WHERE id = $1 LIMIT 1',
            [userId]
          );
          if (!userRes.rows[0]) throw new Error('User not found.');

          const adminCountRes = await client.query<{ c: number | string }>(
            `SELECT COUNT(DISTINCT u.id) AS c
             FROM qke_users u
             JOIN qke_user_roles ur ON ur.user_id = u.id
             JOIN qke_roles r ON r.id = ur.role_id
             WHERE r.role_key = 'qke_administrator' AND u.status = 'active'`
          );
          const isTargetAdminRes = await client.query<{ c: number | string }>(
            `SELECT COUNT(*) AS c
             FROM qke_user_roles ur
             JOIN qke_roles r ON r.id = ur.role_id
             WHERE ur.user_id = $1 AND r.role_key = 'qke_administrator'`,
            [userId]
          );
          const isTargetAdmin = Number(isTargetAdminRes.rows[0]?.c ?? 0) > 0;
          const activeAdmins = Number(adminCountRes.rows[0]?.c ?? 0);
          if (
            isTargetAdmin &&
            activeAdmins <= 1 &&
            (nextStatus === 'disabled' || (nextRole && nextRole !== 'qke_administrator'))
          ) {
            throw new Error('Cannot disable or demote the last active administrator.');
          }

          if (nextStatus === 'active' || nextStatus === 'disabled') {
            await client.query('UPDATE qke_users SET status = $1 WHERE id = $2', [nextStatus, userId]);
            if (nextStatus === 'disabled') {
              await client.query('UPDATE qke_auth_sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL', [
                new Date().toISOString(),
                userId
              ]);
            }
          }
          if (nextRole && ['qke_reviewer', 'qke_senior_reviewer', 'qke_administrator'].includes(nextRole)) {
            const roleRes = await client.query<{ id: string }>('SELECT id FROM qke_roles WHERE role_key = $1', [nextRole]);
            if (roleRes.rows[0]?.id) {
              await client.query('DELETE FROM qke_user_roles WHERE user_id = $1', [userId]);
              await client.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [userId, roleRes.rows[0].id]);
            }
          }
        });
        return {
          text: `Updated user ${userId}.`,
          data: { userId, status: nextStatus || undefined, roleKey: nextRole || undefined }
        };
      }
    },
    {
      name: 'mcp_status',
      title: 'MCP Server Status',
      titleAr: 'حالة خادم MCP',
      description: 'Return live MCP server capabilities, auth methods, enabled tools count, discovery URLs, and database driver.',
      domain: 'admin',
      requiredScope: 'mcp:admin',
      readOnly: true,
      outputTemplate: WIDGET_URIS.adminConsole,
      inputSchema: { type: 'object', properties: {} },
      execute: async (_args, ctx) => {
        const tools = deps.getAllTools();
        const policies = await deps.getToolPolicies(ctx.db);
        const enabledTools = tools.filter((t) => policies.get(t.name)?.enabled !== false).length;
        const [keysRes, clientsRes, pendingRes] = await Promise.all([
          ctx.db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_mcp_api_keys WHERE status = 'active'"),
          ctx.db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_mcp_oauth_clients WHERE status = 'active'"),
          ctx.db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_mcp_confirmations WHERE status = 'pending'")
        ]);
        const status = {
          driver: ctx.db.driver,
          endpoint: `${ctx.publicBaseUrl}/mcp`,
          authModes: ['api_key', 'bearer_pat', 'session_bearer', 'oauth2_pkce_dcr_cimd', 'client_credentials'],
          discovery: {
            protectedResource: `${ctx.publicBaseUrl}/.well-known/oauth-protected-resource`,
            authorizationServer: `${ctx.publicBaseUrl}/.well-known/oauth-authorization-server`
          },
          totalTools: tools.length,
          enabledTools,
          activeApiKeys: Number(keysRes.rows[0]?.c ?? 0),
          activeOAuthClients: Number(clientsRes.rows[0]?.c ?? 0),
          pendingConfirmations: Number(pendingRes.rows[0]?.c ?? 0),
          supportedScopes: [...ALL_MCP_SCOPES]
        };
        return {
          text: `MCP healthy (${ctx.db.driver}): ${enabledTools}/${tools.length} tools enabled, ${status.activeApiKeys} active keys, ${status.activeOAuthClients} OAuth clients, ${status.pendingConfirmations} pending confirmations.`,
          data: status
        };
      }
    },
    {
      name: 'mcp_list_tools_policy',
      title: 'List MCP Tool Policies',
      titleAr: 'عرض سياسات أدوات MCP',
      description: 'Inspect enabled/disabled status, confirmation requirement, rate limits, and scopes for every MCP tool.',
      domain: 'admin',
      requiredScope: 'mcp:admin',
      readOnly: true,
      inputSchema: { type: 'object', properties: {} },
      execute: async (_args, ctx) => {
        const policies = await deps.getToolPolicies(ctx.db);
        const tools = deps.getAllTools().map((t) => {
          const p = policies.get(t.name);
          return {
            name: t.name,
            title: t.title,
            titleAr: t.titleAr,
            domain: t.domain,
            requiredScope: t.requiredScope,
            readOnly: Boolean(t.readOnly),
            destructive: Boolean(t.destructive),
            outputTemplate: t.outputTemplate ?? null,
            enabled: p ? p.enabled : true,
            requiresConfirmation: p ? p.requiresConfirmation : Boolean(t.defaultRequiresConfirmation),
            rateLimitPerMin: p ? p.rateLimitPerMin : (t.defaultRateLimitPerMin ?? 60)
          };
        });
        return {
          text: `Returned policies for ${tools.length} MCP tool(s).`,
          data: { tools }
        };
      }
    },
    {
      name: 'mcp_update_tool_policy',
      title: 'Enable/Disable/Configure Tool',
      titleAr: 'تفعيل أو تعطيل أو ضبط أداة MCP',
      description: 'Enable, disable, adjust confirmation requirement, or update rate limit for any MCP tool (requires confirmation).',
      domain: 'admin',
      requiredScope: 'mcp:admin',
      defaultRequiresConfirmation: true,
      outputTemplate: WIDGET_URIS.adminConsole,
      inputSchema: {
        type: 'object',
        properties: {
          toolName: { type: 'string' },
          enabled: { type: 'boolean' },
          requiresConfirmation: { type: 'boolean' },
          rateLimitPerMin: { type: 'integer', minimum: 1, maximum: 600 }
        },
        required: ['toolName']
      },
      buildPreview: async (args, ctx) => {
        const toolName = strArg(args, 'toolName');
        const policies = await deps.getToolPolicies(ctx.db);
        const current = policies.get(toolName);
        if (!deps.getAllTools().some((t) => t.name === toolName)) {
          throw new Error(`Unknown tool: ${toolName}`);
        }
        return {
          summary: `Update policy for tool "${toolName}".`,
          before: current ?? { enabled: true },
          after: {
            enabled: args.enabled !== undefined ? Boolean(args.enabled) : current?.enabled ?? true,
            requiresConfirmation:
              args.requiresConfirmation !== undefined
                ? Boolean(args.requiresConfirmation)
                : current?.requiresConfirmation ?? false,
            rateLimitPerMin: args.rateLimitPerMin !== undefined ? numArg(args, 'rateLimitPerMin', 60, 1, 600) : current?.rateLimitPerMin ?? 60
          }
        };
      },
      execute: async (args, ctx) => {
        const toolName = strArg(args, 'toolName');
        const updated = await deps.updateToolPolicy(
          ctx.db,
          toolName,
          {
            enabled: args.enabled !== undefined ? Boolean(args.enabled) : undefined,
            requiresConfirmation: args.requiresConfirmation !== undefined ? Boolean(args.requiresConfirmation) : undefined,
            rateLimitPerMin: args.rateLimitPerMin !== undefined ? numArg(args, 'rateLimitPerMin', 60, 1, 600) : undefined
          },
          ctx.principal.userId
        );
        return {
          text: `Updated policy for tool "${toolName}" (enabled=${updated.enabled}, confirm=${updated.requiresConfirmation}).`,
          data: { policy: updated }
        };
      }
    },
    {
      name: 'mcp_list_credentials',
      title: 'List API Keys & OAuth Clients',
      titleAr: 'عرض المفاتيح وعملاء OAuth',
      description: 'List active/disabled/revoked API keys, Bearer PATs, and OAuth 2.1 clients (secrets never returned).',
      domain: 'admin',
      requiredScope: 'mcp:admin',
      readOnly: true,
      inputSchema: { type: 'object', properties: {} },
      execute: async (_args, ctx) => {
        const [apiKeys, oauthClients] = await Promise.all([listApiKeys(ctx.db), listOAuthClients(ctx.db)]);
        return {
          text: `Listed ${apiKeys.length} API key/PAT record(s) and ${oauthClients.length} OAuth 2.1 client(s).`,
          data: { apiKeys, oauthClients }
        };
      }
    },
    {
      name: 'mcp_manage_credential',
      title: 'Create/Disable/Revoke MCP Credential',
      titleAr: 'إنشاء أو تعطيل أو إلغاء اعتماد MCP',
      description: 'Create, disable, enable, revoke an API key/PAT or OAuth 2.1 client, or rotate a confidential OAuth client secret (requires confirmation).',
      domain: 'admin',
      requiredScope: 'mcp:admin',
      defaultRequiresConfirmation: true,
      outputTemplate: WIDGET_URIS.adminConsole,
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['create_key', 'set_key_status', 'create_oauth_client', 'set_oauth_status', 'rotate_oauth_secret']
          },
          id: { type: 'string' },
          label: { type: 'string' },
          tokenKind: { type: 'string', enum: ['api_key', 'bearer_pat'] },
          clientType: { type: 'string', enum: ['public', 'confidential'] },
          redirectUris: { type: 'array', items: { type: 'string' } },
          scopes: { type: 'array', items: { type: 'string' } },
          status: { type: 'string', enum: ['active', 'disabled', 'revoked'] },
          expiresInDays: { type: 'integer', minimum: 1, maximum: 3650 }
        },
        required: ['action']
      },
      buildPreview: async (args) => ({
        summary: `Execute credential action "${strArg(args, 'action')}"${strArg(args, 'label') ? ` for "${strArg(args, 'label')}"` : ''}.`,
        after: {
          action: strArg(args, 'action'),
          id: strArg(args, 'id') || undefined,
          label: strArg(args, 'label') || undefined,
          status: strArg(args, 'status') || undefined,
          scopes: args.scopes ?? undefined
        }
      }),
      execute: async (args, ctx) => {
        const action = strArg(args, 'action');
        if (action === 'create_key') {
          const created = await createApiKey(ctx.db, {
            label: strArg(args, 'label') || 'Agent Key',
            ownerUserId: ctx.principal.userId.startsWith('client:') ? strArg(args, 'ownerUserId') : ctx.principal.userId,
            createdByUserId: ctx.principal.userId,
            tokenKind: strArg(args, 'tokenKind') === 'bearer_pat' ? 'bearer_pat' : 'api_key',
            scopes: normalizeScopes(args.scopes, ['quran:read', 'search:read', 'collections:read']),
            expiresInDays: args.expiresInDays !== undefined ? numArg(args, 'expiresInDays', 90, 1, 3650) : 90
          });
          return {
            text: `Created ${created.tokenKind} "${created.label}" (${created.keyPrefix}). Save the secret now—it will not be shown again.`,
            data: { credential: created }
          };
        }
        if (action === 'set_key_status') {
          const st = strArg(args, 'status');
          if (!['active', 'disabled', 'revoked'].includes(st)) throw new Error('Invalid status.');
          const ok = await updateApiKeyStatus(ctx.db, strArg(args, 'id'), st as 'active' | 'disabled' | 'revoked');
          if (!ok) throw new Error('API key not found or already revoked.');
          return { text: `API key ${strArg(args, 'id')} set to ${st}.`, data: { ok: true, id: strArg(args, 'id'), status: st } };
        }
        if (action === 'create_oauth_client') {
          const created = await createOAuthClient(ctx.db, {
            clientName: strArg(args, 'label') || 'MCP OAuth Client',
            clientType: strArg(args, 'clientType') === 'confidential' ? 'confidential' : 'public',
            redirectUris: Array.isArray(args.redirectUris) ? args.redirectUris.map(String) : [],
            allowedScopes: normalizeScopes(args.scopes, ['quran:read', 'search:read', 'collections:read']),
            createdByUserId: ctx.principal.userId
          });
          return {
            text: `Created OAuth client "${created.client_name}" (${created.client_id}).`,
            data: { client: created }
          };
        }
        if (action === 'set_oauth_status') {
          const st = strArg(args, 'status');
          if (!['active', 'disabled', 'revoked'].includes(st)) throw new Error('Invalid status.');
          const ok = await updateOAuthClient(ctx.db, strArg(args, 'id'), { status: st as 'active' | 'disabled' | 'revoked' });
          if (!ok) throw new Error('OAuth client not found.');
          return { text: `OAuth client ${strArg(args, 'id')} set to ${st}.`, data: { ok: true, id: strArg(args, 'id'), status: st } };
        }
        if (action === 'rotate_oauth_secret') {
          const rotated = await rotateOAuthClientSecret(ctx.db, strArg(args, 'id'));
          if (!rotated) throw new Error('OAuth client not found.');
          return { text: `Rotated secret for client ${rotated.client_id}. Save it now.`, data: rotated };
        }
        throw new Error(`Unsupported action: ${action}`);
      }
    },
    {
      name: 'mcp_list_confirmations',
      title: 'List Confirmation Challenges',
      titleAr: 'عرض طلبات التأكيد المعلقة',
      description: 'List pending, executed, cancelled, or expired confirmation challenges for sensitive admin tools.',
      domain: 'admin',
      requiredScope: 'mcp:admin',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['all', 'pending', 'executed', 'cancelled', 'expired'] },
          limit: { type: 'integer', minimum: 1, maximum: 100 }
        }
      },
      execute: async (args, ctx) => {
        const items = await listConfirmations(ctx.db, {
          status: strArg(args, 'status') || 'pending',
          limit: numArg(args, 'limit', 30, 1, 100)
        });
        return {
          text: `Found ${items.length} confirmation record(s).`,
          data: { confirmations: items }
        };
      }
    },
    {
      name: 'mcp_resolve_confirmation',
      title: 'Approve or Cancel Confirmation',
      titleAr: 'اعتماد أو إلغاء طلب تأكيد',
      description: 'Approve and execute (or cancel) a pending sensitive tool confirmation challenge.',
      domain: 'admin',
      requiredScope: 'mcp:admin',
      outputTemplate: WIDGET_URIS.adminConsole,
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          decision: { type: 'string', enum: ['approve', 'cancel'] }
        },
        required: ['id', 'decision']
      },
      execute: async (args, ctx) => {
        const id = strArg(args, 'id');
        const decision = strArg(args, 'decision');
        if (decision === 'cancel') {
          const ok = await cancelConfirmation(ctx.db, id, ctx.principal.userId);
          if (!ok) throw new Error('Confirmation not found or already resolved.');
          return { text: `Cancelled confirmation ${id}.`, data: { id, status: 'cancelled' } };
        }
        if (decision === 'approve') {
          const existing = await getConfirmationById(ctx.db, id);
          if (!existing || existing.status !== 'pending') throw new Error('Pending confirmation not found.');
          const result = await deps.executeConfirmedRecord(ctx.db, id, ctx.principal.userId, ctx.publicBaseUrl);
          return { text: `Approved and executed confirmation ${id} (${existing.tool_name}).`, data: { id, status: 'executed', result } };
        }
        throw new Error('decision must be approve or cancel.');
      }
    },
    {
      name: 'audit_query_logs',
      title: 'Query Immutable Audit Logs',
      titleAr: 'استعلام سجل التدقيق',
      description: 'Search and filter immutable MCP tool and authentication audit events (secrets always redacted).',
      domain: 'admin',
      requiredScope: 'audit:read',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: {
          toolName: { type: 'string' },
          outcome: { type: 'string', enum: ['ok', 'denied', 'dry_run', 'error'] },
          authMethod: { type: 'string' },
          query: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
          offset: { type: 'integer', minimum: 0 }
        }
      },
      execute: async (args, ctx) => {
        const res = await queryAuditLogs(ctx.db, {
          toolName: strArg(args, 'toolName') || undefined,
          outcome: strArg(args, 'outcome') || undefined,
          authMethod: strArg(args, 'authMethod') || undefined,
          query: strArg(args, 'query') || undefined,
          limit: numArg(args, 'limit', 30, 1, 100),
          offset: numArg(args, 'offset', 0, 0, 50_000)
        });
        return {
          text: `Returned ${res.logs.length} of ${res.total} audit log event(s).`,
          data: res
        };
      }
    }
  ];
}
