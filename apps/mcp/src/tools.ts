import { checkRateLimit, recordAuditLog } from './audit.js';
import {
  consumeConfirmationToken,
  createConfirmationChallengeWithArgs,
  getConfirmationById,
  markConfirmationExecuted
} from './confirmations.js';
import { hashPassword } from './crypto.js';
import { loadUserWithRbac } from './auth.js';
import { DATA_AND_GOVERNANCE_TOOLS } from './tools-data.js';
import { DATABASE_ADMIN_TOOLS } from './tools-database.js';
import { buildAdminTools } from './tools-admin.js';
import {
  SCOPE_INFO,
  permissionsToScopes,
  type McpDb,
  type McpPrincipal,
  type McpToolDefinition,
  type McpToolPolicy,
  type McpToolResult
} from './types.js';
import { WIDGET_URIS } from './widgets.js';

export async function getToolPolicies(db: McpDb): Promise<Map<string, McpToolPolicy>> {
  const res = await db.query<Record<string, unknown>>('SELECT * FROM qke_mcp_tool_policies');
  const map = new Map<string, McpToolPolicy>();
  for (const row of res.rows) {
    map.set(String(row.tool_name), {
      toolName: String(row.tool_name),
      domain: String(row.domain) as McpToolPolicy['domain'],
      enabled: Number(row.enabled) === 1 || row.enabled === true,
      requiresConfirmation: Number(row.requires_confirmation) === 1 || row.requires_confirmation === true,
      rateLimitPerMin: Number(row.rate_limit_per_min ?? 60),
      updatedByUserId: row.updated_by_user_id ? String(row.updated_by_user_id) : null,
      updatedAt: String(row.updated_at)
    });
  }
  return map;
}

export async function updateToolPolicy(
  db: McpDb,
  toolName: string,
  patch: { enabled?: boolean; requiresConfirmation?: boolean; rateLimitPerMin?: number },
  updatedByUserId: string
): Promise<McpToolPolicy> {
  const tool = findTool(toolName);
  if (!tool) throw new Error(`Unknown MCP tool: ${toolName}`);
  const existing = (await getToolPolicies(db)).get(toolName);
  const next: McpToolPolicy = {
    toolName,
    domain: tool.domain,
    enabled: patch.enabled !== undefined ? patch.enabled : (existing?.enabled ?? true),
    requiresConfirmation:
      patch.requiresConfirmation !== undefined
        ? patch.requiresConfirmation
        : (existing?.requiresConfirmation ?? Boolean(tool.defaultRequiresConfirmation)),
    rateLimitPerMin:
      patch.rateLimitPerMin !== undefined
        ? Math.min(600, Math.max(1, Math.floor(patch.rateLimitPerMin)))
        : (existing?.rateLimitPerMin ?? (tool.defaultRateLimitPerMin ?? 60)),
    updatedByUserId,
    updatedAt: new Date().toISOString()
  };

  if (existing) {
    await db.query(
      `UPDATE qke_mcp_tool_policies
       SET enabled = $1, requires_confirmation = $2, rate_limit_per_min = $3, updated_by_user_id = $4, updated_at = $5
       WHERE tool_name = $6`,
      [next.enabled ? 1 : 0, next.requiresConfirmation ? 1 : 0, next.rateLimitPerMin, updatedByUserId, next.updatedAt, toolName]
    );
  } else {
    await db.query(
      `INSERT INTO qke_mcp_tool_policies
       (tool_name, domain, enabled, requires_confirmation, rate_limit_per_min, updated_by_user_id, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [toolName, tool.domain, next.enabled ? 1 : 0, next.requiresConfirmation ? 1 : 0, next.rateLimitPerMin, updatedByUserId, next.updatedAt]
    );
  }
  return next;
}

export async function executeConfirmedRecord(
  db: McpDb,
  confirmationId: string,
  resolverUserId: string,
  publicBaseUrl: string
): Promise<Record<string, unknown>> {
  const rec = await getConfirmationById(db, confirmationId);
  if (!rec) throw new Error('Confirmation record not found.');
  if (rec.status !== 'pending') throw new Error(`Confirmation is already ${rec.status}.`);

  const tool = findTool(rec.tool_name);
  if (!tool) throw new Error(`Tool ${rec.tool_name} no longer exists.`);

  const resolver = await loadUserWithRbac(db, resolverUserId);
  if (!resolver) throw new Error('Resolver user not found or disabled.');
  const resolverPrincipal: McpPrincipal = {
    userId: resolver.id,
    email: resolver.email,
    displayName: resolver.displayName,
    roles: resolver.roles,
    permissions: resolver.permissions,
    scopes: permissionsToScopes(resolver.permissions),
    authMethod: 'session_bearer',
    credentialId: `confirm:${confirmationId}`,
    clientName: 'Confirmation Approval'
  };

  if (!resolverPrincipal.scopes.includes(tool.requiredScope)) {
    throw new Error(`Insufficient permission to approve tool ${tool.name} (needs ${tool.requiredScope}).`);
  }

  const policies = await getToolPolicies(db);
  const policy: McpToolPolicy = policies.get(tool.name) ?? {
    toolName: tool.name,
    domain: tool.domain,
    enabled: true,
    requiresConfirmation: Boolean(tool.defaultRequiresConfirmation),
    rateLimitPerMin: tool.defaultRateLimitPerMin ?? 60,
    updatedByUserId: null,
    updatedAt: new Date().toISOString()
  };

  const started = Date.now();
  const out = await tool.execute(rec.args, {
    db,
    principal: resolverPrincipal,
    publicBaseUrl,
    policy,
    bypassConfirmation: true
  });
  await markConfirmationExecuted(db, confirmationId, resolverUserId, out.data);
  await recordAuditLog(db, {
    actorUserId: resolverUserId,
    actorLabel: resolver.displayName,
    authMethod: resolverPrincipal.authMethod,
    clientName: resolverPrincipal.clientName,
    toolName: tool.name,
    actionKind: 'confirmation_executed',
    scopes: [tool.requiredScope],
    inputSummary: rec.args,
    outcome: 'ok',
    durationMs: Date.now() - started
  });
  return out.data;
}

const ADMIN_TOOLS = buildAdminTools({
  getAllTools: () => ALL_MCP_TOOLS,
  getToolPolicies,
  updateToolPolicy,
  executeConfirmedRecord
});

export const ALL_MCP_TOOLS: McpToolDefinition[] = [...DATA_AND_GOVERNANCE_TOOLS, ...DATABASE_ADMIN_TOOLS, ...ADMIN_TOOLS];

export function findTool(name: string): McpToolDefinition | undefined {
  return ALL_MCP_TOOLS.find((t) => t.name === name);
}

export function describeToolForProtocol(tool: McpToolDefinition, policy?: McpToolPolicy) {
  const requiresConfirmation = policy ? policy.requiresConfirmation : Boolean(tool.defaultRequiresConfirmation);
  const extraProps: Record<string, unknown> = requiresConfirmation
    ? {
        confirmationToken: {
          type: 'string',
          description: 'Single-use confirmation token returned by the dry-run preview call.'
        },
        dryRun: {
          type: 'boolean',
          description: 'Preview affected state without executing changes.'
        }
      }
    : {};

  return {
    name: tool.name,
    title: tool.title,
    description: `${tool.description} [Scope: ${tool.requiredScope}${requiresConfirmation ? ' · Two-step confirmation' : ''}]`,
    inputSchema: {
      type: 'object',
      properties: { ...tool.inputSchema.properties, ...extraProps },
      ...(tool.inputSchema.required ? { required: tool.inputSchema.required } : {}),
      additionalProperties: false
    },
    annotations: {
      title: tool.title,
      readOnlyHint: Boolean(tool.readOnly),
      destructiveHint: Boolean(tool.destructive),
      openWorldHint: false
    },
    ...(tool.outputTemplate
      ? {
          _meta: {
            'openai/outputTemplate': tool.outputTemplate,
            'openai/widgetAccessible': true,
            'openai/toolInvocation/invoking': `${tool.titleAr}…`,
            'openai/toolInvocation/invoked': tool.title
          }
        }
      : {})
  };
}

export async function invokeMcpTool(
  db: McpDb,
  principal: McpPrincipal,
  name: string,
  rawArgs: Record<string, unknown> | undefined,
  publicBaseUrl: string
): Promise<McpToolResult> {
  const started = Date.now();
  const args = rawArgs && typeof rawArgs === 'object' ? { ...rawArgs } : {};
  const confirmationToken = typeof args.confirmationToken === 'string' ? args.confirmationToken.trim() : '';
  const dryRun = args.dryRun === true;
  delete args.confirmationToken;
  delete args.dryRun;

  const tool = findTool(name);
  if (!tool) {
    await recordAuditLog(db, {
      actorUserId: principal.userId,
      actorLabel: principal.displayName,
      authMethod: principal.authMethod,
      clientName: principal.clientName,
      toolName: name,
      outcome: 'denied',
      errorMessage: 'Unknown tool',
      durationMs: Date.now() - started
    });
    return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  }

  const policies = await getToolPolicies(db);
  const policy: McpToolPolicy = policies.get(tool.name) ?? {
    toolName: tool.name,
    domain: tool.domain,
    enabled: true,
    requiresConfirmation: Boolean(tool.defaultRequiresConfirmation),
    rateLimitPerMin: tool.defaultRateLimitPerMin ?? 60,
    updatedByUserId: null,
    updatedAt: new Date().toISOString()
  };

  if (!policy.enabled) {
    await recordAuditLog(db, {
      actorUserId: principal.userId,
      actorLabel: principal.displayName,
      authMethod: principal.authMethod,
      clientName: principal.clientName,
      toolName: tool.name,
      scopes: [tool.requiredScope],
      inputSummary: args,
      outcome: 'denied',
      errorMessage: 'Tool is disabled by administrator policy.',
      durationMs: Date.now() - started
    });
    return { content: [{ type: 'text', text: `Tool "${tool.name}" is currently disabled by administrator policy.` }], isError: true };
  }

  const reqPerm = SCOPE_INFO[tool.requiredScope].permission;
  const hasScope = principal.scopes.includes(tool.requiredScope);
  const hasPerm =
    !reqPerm ||
    principal.permissions.includes(reqPerm) ||
    (tool.requiredScope.startsWith('collections:') && principal.permissions.includes('qke.quran.import')) ||
    (tool.requiredScope === 'audit:read' && principal.permissions.includes('qke.users.manage')) ||
    ((tool.requiredScope === 'mcp:admin' || tool.requiredScope === 'db:read' || tool.requiredScope === 'db:admin') &&
      principal.permissions.includes('qke.users.manage'));

  if (!hasScope || !hasPerm) {
    await recordAuditLog(db, {
      actorUserId: principal.userId,
      actorLabel: principal.displayName,
      authMethod: principal.authMethod,
      clientName: principal.clientName,
      toolName: tool.name,
      scopes: [tool.requiredScope],
      inputSummary: args,
      outcome: 'denied',
      errorMessage: `Missing required scope ${tool.requiredScope}`,
      durationMs: Date.now() - started
    });
    return {
      content: [{ type: 'text', text: `Access denied: requires scope "${tool.requiredScope}".` }],
      isError: true
    };
  }

  const rate = checkRateLimit(`${principal.credentialId}:${tool.name}`, policy.rateLimitPerMin);
  if (!rate.allowed) {
    return {
      content: [{ type: 'text', text: `Rate limit exceeded for ${tool.name}. Retry after ${rate.retryAfterSec}s.` }],
      isError: true
    };
  }

  try {
    let execArgs = args;
    let consumedId: string | null = null;

    if (policy.requiresConfirmation || dryRun) {
      if (!confirmationToken) {
        const preview = tool.buildPreview
          ? await tool.buildPreview(args, { db, principal, publicBaseUrl, policy, dryRun: true })
          : { summary: `Execute sensitive tool "${tool.name}"`, after: args };
        let executionArgs = { ...args };
        if (tool.name === 'users_create' && typeof executionArgs.password === 'string' && executionArgs.password.length >= 12) {
          executionArgs.passwordHash = await hashPassword(executionArgs.password);
          delete executionArgs.password;
        }
        const challenge = await createConfirmationChallengeWithArgs(db, {
          principal,
          toolName: tool.name,
          executionArgs,
          preview
        });
        await recordAuditLog(db, {
          actorUserId: principal.userId,
          actorLabel: principal.displayName,
          authMethod: principal.authMethod,
          clientName: principal.clientName,
          toolName: tool.name,
          actionKind: 'confirmation_requested',
          scopes: [tool.requiredScope],
          inputSummary: args,
          outcome: 'dry_run',
          durationMs: Date.now() - started
        });
        return {
          content: [
            {
              type: 'text',
              text: `Confirmation required for "${tool.name}".\nPreview: ${preview.summary}\nRe-call "${tool.name}" with confirmationToken="${challenge.confirmationToken}" before ${challenge.expiresAt} (or approve confirmation ${challenge.id} in /admin/mcp).`
            }
          ],
          structuredContent: {
            confirmationRequired: true,
            confirmationId: challenge.id,
            confirmationToken: challenge.confirmationToken,
            expiresAt: challenge.expiresAt,
            toolName: tool.name,
            preview
          },
          _meta: { 'openai/outputTemplate': WIDGET_URIS.adminConsole }
        };
      }

      const verified = await consumeConfirmationToken(db, confirmationToken, tool.name, principal.userId);
      if (!verified.ok) {
        await recordAuditLog(db, {
          actorUserId: principal.userId,
          actorLabel: principal.displayName,
          authMethod: principal.authMethod,
          clientName: principal.clientName,
          toolName: tool.name,
          outcome: 'denied',
          errorMessage: verified.error,
          durationMs: Date.now() - started
        });
        return { content: [{ type: 'text', text: verified.error }], isError: true };
      }
      execArgs = verified.record.args;
      consumedId = verified.record.id;
    }

    const result = await tool.execute(execArgs, {
      db,
      principal,
      publicBaseUrl,
      policy,
      confirmationToken: confirmationToken || undefined
    });

    if (consumedId) {
      await markConfirmationExecuted(db, consumedId, principal.userId, result.data);
    }

    await recordAuditLog(db, {
      actorUserId: principal.userId,
      actorLabel: principal.displayName,
      authMethod: principal.authMethod,
      clientName: principal.clientName,
      toolName: tool.name,
      scopes: [tool.requiredScope],
      inputSummary: execArgs,
      outcome: 'ok',
      durationMs: Date.now() - started
    });

    return {
      content: [{ type: 'text', text: result.text }],
      structuredContent: result.data,
      ...(tool.outputTemplate || result.meta
        ? {
            _meta: {
              ...(tool.outputTemplate ? { 'openai/outputTemplate': tool.outputTemplate } : {}),
              ...(result.meta ?? {})
            }
          }
        : {})
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tool execution failed.';
    await recordAuditLog(db, {
      actorUserId: principal.userId,
      actorLabel: principal.displayName,
      authMethod: principal.authMethod,
      clientName: principal.clientName,
      toolName: tool.name,
      scopes: [tool.requiredScope],
      inputSummary: args,
      outcome: 'error',
      errorMessage: message,
      durationMs: Date.now() - started
    });
    return {
      content: [{ type: 'text', text: `Error executing ${tool.name}: ${message}` }],
      isError: true
    };
  }
}
