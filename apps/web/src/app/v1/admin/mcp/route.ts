import { NextResponse } from 'next/server';
import {
  ALL_MCP_SCOPES,
  ALL_MCP_TOOLS,
  buildDownloadablePluginBundle,
  cancelConfirmation,
  createApiKey,
  createOAuthClient,
  executeConfirmedRecord,
  getPublicBaseUrl,
  getToolPolicies,
  listApiKeys,
  listConfirmations,
  listOAuthClients,
  normalizeScopes,
  queryAuditLogs,
  recordAuditLog,
  rotateOAuthClientSecret,
  updateApiKeyStatus,
  updateOAuthClient,
  updateToolPolicy,
  type McpDb
} from '@qke/mcp';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { canManageMcp } from '@/lib/qke-mcp-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageMcp(reviewer.permissions)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });

  const db = getDb() as unknown as McpDb;
  const url = new URL(request.url);
  const baseUrl = getPublicBaseUrl(request.url);
  const auditOutcome = url.searchParams.get('outcome') ?? undefined;
  const auditQuery = url.searchParams.get('q') ?? undefined;
  const auditMethod = url.searchParams.get('authMethod') ?? undefined;

  try {
    const [apiKeys, oauthClients, policies, confirmations, audit] = await Promise.all([
      listApiKeys(db),
      listOAuthClients(db),
      getToolPolicies(db),
      listConfirmations(db, { status: 'all', limit: 60 }),
      queryAuditLogs(db, {
        outcome: auditOutcome && auditOutcome !== 'all' ? auditOutcome : undefined,
        authMethod: auditMethod && auditMethod !== 'all' ? auditMethod : undefined,
        query: auditQuery || undefined,
        limit: 80
      })
    ]);

    const tools = ALL_MCP_TOOLS.map((t) => {
      const p = policies.get(t.name);
      return {
        name: t.name,
        title: t.title,
        titleAr: t.titleAr,
        description: t.description,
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

    return NextResponse.json(
      {
        endpoint: `${baseUrl}/mcp`,
        baseUrl,
        driver: db.driver,
        supportedScopes: [...ALL_MCP_SCOPES],
        discovery: {
          protectedResource: `${baseUrl}/.well-known/oauth-protected-resource`,
          authorizationServer: `${baseUrl}/.well-known/oauth-authorization-server`,
          register: `${baseUrl}/oauth/register`,
          authorize: `${baseUrl}/oauth/authorize`,
          token: `${baseUrl}/oauth/token`,
          revoke: `${baseUrl}/oauth/revoke`,
          introspect: `${baseUrl}/oauth/introspect`
        },
        apiKeys,
        oauthClients,
        tools,
        confirmations,
        audit,
        pluginBundle: buildDownloadablePluginBundle(baseUrl)
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load MCP admin state.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageMcp(reviewer.permissions)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });

  const db = getDb() as unknown as McpDb;
  const baseUrl = getPublicBaseUrl(request.url);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const action = String(body.action ?? '');

  try {
    if (action === 'create_api_key') {
      const label = String(body.label ?? '').trim();
      if (!label) return NextResponse.json({ error: 'Label is required.' }, { status: 400 });
      const tokenKind = body.tokenKind === 'bearer_pat' ? 'bearer_pat' : 'api_key';
      const scopes = normalizeScopes(body.scopes, ['quran:read', 'search:read', 'collections:read']);
      const expiresInDays =
        body.expiresInDays !== undefined && body.expiresInDays !== null && String(body.expiresInDays) !== ''
          ? Number(body.expiresInDays)
          : 90;

      const created = await createApiKey(db, {
        label,
        ownerUserId: reviewer.id,
        createdByUserId: reviewer.id,
        tokenKind,
        scopes,
        expiresInDays: Number.isFinite(expiresInDays) ? expiresInDays : 90
      });
      await recordAuditLog(db, {
        actorUserId: reviewer.id,
        actorLabel: reviewer.displayName,
        authMethod: 'web_session',
        clientName: 'Admin Console',
        toolName: 'admin_create_api_key',
        actionKind: 'credential',
        scopes,
        inputSummary: { label, tokenKind, expiresInDays },
        outcome: 'ok'
      });
      return NextResponse.json({ credential: created }, { status: 201 });
    }

    if (action === 'set_api_key_status') {
      const id = String(body.id ?? '');
      const status = String(body.status ?? '');
      if (!['active', 'disabled', 'revoked'].includes(status)) {
        return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
      }
      const ok = await updateApiKeyStatus(db, id, status as 'active' | 'disabled' | 'revoked');
      if (!ok) return NextResponse.json({ error: 'Key not found or already revoked.' }, { status: 404 });
      await recordAuditLog(db, {
        actorUserId: reviewer.id,
        actorLabel: reviewer.displayName,
        authMethod: 'web_session',
        clientName: 'Admin Console',
        toolName: 'admin_set_api_key_status',
        actionKind: 'credential',
        inputSummary: { id, status },
        outcome: 'ok'
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'create_oauth_client') {
      const clientName = String(body.clientName ?? '').trim();
      const clientType = body.clientType === 'confidential' ? 'confidential' : 'public';
      const redirectUris = Array.isArray(body.redirectUris)
        ? body.redirectUris.map(String)
        : String(body.redirectUris ?? '')
            .split(/[\n,]+/)
            .map((s) => s.trim())
            .filter(Boolean);
      const allowedScopes = normalizeScopes(body.scopes, ['quran:read', 'search:read', 'collections:read']);
      const created = await createOAuthClient(db, {
        clientName,
        clientType,
        redirectUris,
        allowedScopes,
        createdByUserId: reviewer.id
      });
      await recordAuditLog(db, {
        actorUserId: reviewer.id,
        actorLabel: reviewer.displayName,
        authMethod: 'web_session',
        clientName: 'Admin Console',
        toolName: 'admin_create_oauth_client',
        actionKind: 'oauth_client',
        scopes: allowedScopes,
        inputSummary: { clientName, clientType, redirectUris },
        outcome: 'ok'
      });
      return NextResponse.json({ client: created }, { status: 201 });
    }

    if (action === 'update_oauth_client') {
      const id = String(body.id ?? '');
      const status = body.status ? String(body.status) : undefined;
      if (status && !['active', 'disabled', 'revoked'].includes(status)) {
        return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
      }
      const allowedScopes = body.scopes ? normalizeScopes(body.scopes, ['quran:read']) : undefined;
      const ok = await updateOAuthClient(db, id, {
        status: status as 'active' | 'disabled' | 'revoked' | undefined,
        allowedScopes
      });
      if (!ok) return NextResponse.json({ error: 'Client not found.' }, { status: 404 });
      await recordAuditLog(db, {
        actorUserId: reviewer.id,
        actorLabel: reviewer.displayName,
        authMethod: 'web_session',
        clientName: 'Admin Console',
        toolName: 'admin_update_oauth_client',
        actionKind: 'oauth_client',
        inputSummary: { id, status, allowedScopes },
        outcome: 'ok'
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'rotate_oauth_secret') {
      const rotated = await rotateOAuthClientSecret(db, String(body.id ?? ''));
      if (!rotated) return NextResponse.json({ error: 'Client not found.' }, { status: 404 });
      await recordAuditLog(db, {
        actorUserId: reviewer.id,
        actorLabel: reviewer.displayName,
        authMethod: 'web_session',
        clientName: 'Admin Console',
        toolName: 'admin_rotate_oauth_secret',
        actionKind: 'oauth_client',
        inputSummary: { clientId: rotated.client_id },
        outcome: 'ok'
      });
      return NextResponse.json(rotated);
    }

    if (action === 'update_tool_policy') {
      const toolName = String(body.toolName ?? '');
      const updated = await updateToolPolicy(
        db,
        toolName,
        {
          enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
          requiresConfirmation: body.requiresConfirmation !== undefined ? Boolean(body.requiresConfirmation) : undefined,
          rateLimitPerMin: body.rateLimitPerMin !== undefined ? Number(body.rateLimitPerMin) : undefined
        },
        reviewer.id
      );
      await recordAuditLog(db, {
        actorUserId: reviewer.id,
        actorLabel: reviewer.displayName,
        authMethod: 'web_session',
        clientName: 'Admin Console',
        toolName: 'admin_update_tool_policy',
        actionKind: 'policy',
        inputSummary: { toolName, enabled: updated.enabled, requiresConfirmation: updated.requiresConfirmation },
        outcome: 'ok'
      });
      return NextResponse.json({ policy: updated });
    }

    if (action === 'resolve_confirmation') {
      const id = String(body.id ?? '');
      const decision = String(body.decision ?? '');
      if (decision === 'cancel') {
        const ok = await cancelConfirmation(db, id, reviewer.id);
        if (!ok) return NextResponse.json({ error: 'Confirmation not found or already resolved.' }, { status: 404 });
        return NextResponse.json({ ok: true, status: 'cancelled' });
      }
      if (decision === 'approve') {
        const result = await executeConfirmedRecord(db, id, reviewer.id, baseUrl);
        return NextResponse.json({ ok: true, status: 'executed', result });
      }
      return NextResponse.json({ error: 'Invalid decision.' }, { status: 400 });
    }

    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Action failed.' }, { status });
  }
}
