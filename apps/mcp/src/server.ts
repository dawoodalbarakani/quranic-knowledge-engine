import { authenticateMcpRequest } from './auth.js';
import { hashSecret, newId, timingSafeEqualStr } from './crypto.js';
import {
  extractBasicClientCredentials,
  exchangeAuthorizationCode,
  getAuthorizationServerMetadata,
  getOAuthClient,
  getProtectedResourceMetadata,
  getPublicBaseUrl,
  introspectOAuthToken,
  issueClientCredentialsToken,
  refreshOAuthToken,
  registerDynamicClient,
  revokeOAuthToken
} from './oauth.js';
import { MCP_PROMPTS, PLUGIN_RESOURCES, getPromptMessages, readPluginResource } from './plugin.js';
import { ALL_MCP_TOOLS, describeToolForProtocol, getToolPolicies, invokeMcpTool } from './tools.js';
import {
  SERVER_INFO,
  SUPPORTED_PROTOCOL_VERSIONS,
  type McpDb,
  type McpPrincipal
} from './types.js';
import { WIDGET_RESOURCES, renderWidgetHtml } from './widgets.js';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const globalSessions = globalThis as unknown as {
  __qkeMcpSessions?: Map<string, { userId: string; protocolVersion: string; createdAt: number }>;
};

function getSessions() {
  return (globalSessions.__qkeMcpSessions ??= new Map());
}

function jsonRpcResult(id: string | number | null, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

function jsonRpcError(id: string | number | null, code: number, message: string, data?: unknown) {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

export async function handleJsonRpcMessage(
  db: McpDb,
  principal: McpPrincipal,
  msg: JsonRpcRequest,
  publicBaseUrl: string
): Promise<{ response: Record<string, unknown> | null; sessionId?: string }> {
  const id = msg.id !== undefined ? msg.id : null;
  const method = typeof msg.method === 'string' ? msg.method : '';
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};

  // Notifications have no id and expect no JSON-RPC response
  if (msg.id === undefined && method.startsWith('notifications/')) {
    return { response: null };
  }

  switch (method) {
    case 'initialize': {
      const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : '2025-06-18';
      const sessionId = newId();
      const sessions = getSessions();
      if (sessions.size > 2000) {
        const oldest = sessions.keys().next().value;
        if (oldest) sessions.delete(oldest);
      }
      sessions.set(sessionId, { userId: principal.userId, protocolVersion, createdAt: Date.now() });

      return {
        sessionId,
        response: jsonRpcResult(id, {
          protocolVersion,
          capabilities: {
            tools: { listChanged: true },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
            logging: {}
          },
          serverInfo: SERVER_INFO,
          instructions:
            'Midad Quranic Knowledge Engine MCP server. Quote Uthmani text verbatim from verified tool results, never fabricate roots or morphology, and confirm sensitive administrative actions via the returned confirmationToken.'
        })
      };
    }

    case 'ping':
      return { response: jsonRpcResult(id, {}) };

    case 'logging/setLevel':
      return { response: jsonRpcResult(id, {}) };

    case 'tools/list': {
      const policies = await getToolPolicies(db);
      const tools = ALL_MCP_TOOLS.filter((t) => {
        const p = policies.get(t.name);
        if (p && !p.enabled) return false;
        return principal.scopes.includes(t.requiredScope);
      }).map((t) => describeToolForProtocol(t, policies.get(t.name)));
      return { response: jsonRpcResult(id, { tools }) };
    }

    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : '';
      const args = params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};
      if (!name) return { response: jsonRpcError(id, -32602, 'Tool name is required.') };
      const result = await invokeMcpTool(db, principal, name, args, publicBaseUrl);
      return { response: jsonRpcResult(id, result) };
    }

    case 'resources/list':
      return {
        response: jsonRpcResult(id, {
          resources: [...WIDGET_RESOURCES, ...PLUGIN_RESOURCES]
        })
      };

    case 'resources/templates/list':
      return {
        response: jsonRpcResult(id, {
          resourceTemplates: [
            {
              uriTemplate: 'skill://midad/{skillName}',
              name: 'Midad Agent Skill Guide',
              description: 'Markdown SKILL.md guide for Codex, ChatGPT, Claude, and Gemini agents.',
              mimeType: 'text/markdown'
            }
          ]
        })
      };

    case 'resources/read': {
      const uri = typeof params.uri === 'string' ? params.uri : '';
      const widgetHtml = renderWidgetHtml(uri);
      if (widgetHtml) {
        return {
          response: jsonRpcResult(id, {
            contents: [{ uri, mimeType: 'text/html+skybridge', text: widgetHtml }]
          })
        };
      }
      const pluginRes = readPluginResource(uri, publicBaseUrl);
      if (pluginRes) {
        return {
          response: jsonRpcResult(id, {
            contents: [{ uri, mimeType: pluginRes.mimeType, text: pluginRes.text }]
          })
        };
      }
      return { response: jsonRpcError(id, -32002, `Resource not found: ${uri}`) };
    }

    case 'prompts/list':
      return { response: jsonRpcResult(id, { prompts: MCP_PROMPTS }) };

    case 'prompts/get': {
      const name = typeof params.name === 'string' ? params.name : '';
      const args = params.arguments && typeof params.arguments === 'object'
        ? Object.fromEntries(Object.entries(params.arguments as Record<string, unknown>).map(([k, v]) => [k, String(v ?? '')]))
        : {};
      const messages = getPromptMessages(name, args);
      if (!messages) return { response: jsonRpcError(id, -32602, `Prompt not found: ${name}`) };
      return { response: jsonRpcResult(id, { description: name, messages }) };
    }

    default:
      return { response: jsonRpcError(id, -32601, `Method not found: ${method}`) };
  }
}

export function buildMcpCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin')?.trim();
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, X-API-Key, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id, WWW-Authenticate',
    'Cache-Control': 'no-store'
  };
  if (origin && origin !== 'null') {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

export async function handleMcpHttpRequest(db: McpDb, request: Request): Promise<Response> {
  const cors = buildMcpCorsHeaders(request);
  const publicBaseUrl = getPublicBaseUrl(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const principal = await authenticateMcpRequest(db, request);
  if (!principal) {
    return new Response(
      JSON.stringify({
        error: 'unauthorized',
        error_description: 'Provide Authorization: Bearer <token> (OAuth 2.1 / PAT / session) or X-API-Key.'
      }),
      {
        status: 401,
        headers: {
          ...cors,
          'Content-Type': 'application/json',
          'WWW-Authenticate': `Bearer realm="Midad MCP", resource_metadata="${publicBaseUrl}/.well-known/oauth-protected-resource"`
        }
      }
    );
  }

  if (request.method === 'DELETE') {
    const sid = request.headers.get('mcp-session-id')?.trim();
    if (sid) getSessions().delete(sid);
    return new Response(null, { status: 200, headers: cors });
  }

  if (request.method === 'GET') {
    const accept = request.headers.get('accept') ?? '';
    if (!accept.includes('text/event-stream')) {
      return new Response(
        JSON.stringify({
          server: SERVER_INFO,
          endpoint: `${publicBaseUrl}/mcp`,
          transport: 'streamable-http',
          status: 'ok'
        }),
        { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } }
      );
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`: Midad MCP SSE connected\n\n`));
        controller.enqueue(encoder.encode(`event: ready\ndata: ${JSON.stringify({ server: SERVER_INFO.name })}\n\n`));
        controller.close();
      }
    });
    return new Response(stream, {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'text/event-stream',
        Connection: 'keep-alive'
      }
    });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify(jsonRpcError(null, -32700, 'Parse error')), {
      status: 400,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  const incomingSessionId = request.headers.get('mcp-session-id')?.trim();
  let responseSessionId = incomingSessionId;

  if (Array.isArray(body)) {
    const responses: Record<string, unknown>[] = [];
    for (const item of body) {
      const { response, sessionId } = await handleJsonRpcMessage(
        db,
        principal,
        item as JsonRpcRequest,
        publicBaseUrl
      );
      if (sessionId) responseSessionId = sessionId;
      if (response) responses.push(response);
    }
    if (responses.length === 0) return new Response(null, { status: 202, headers: cors });
    return new Response(JSON.stringify(responses), {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'application/json',
        ...(responseSessionId ? { 'Mcp-Session-Id': responseSessionId } : {})
      }
    });
  }

  const { response, sessionId } = await handleJsonRpcMessage(
    db,
    principal,
    body as JsonRpcRequest,
    publicBaseUrl
  );
  if (sessionId) responseSessionId = sessionId;
  if (!response) return new Response(null, { status: 202, headers: cors });

  const accept = request.headers.get('accept') ?? '';
  if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
    return new Response(`event: message\ndata: ${JSON.stringify(response)}\n\n`, {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'text/event-stream',
        ...(responseSessionId ? { 'Mcp-Session-Id': responseSessionId } : {})
      }
    });
  }

  return new Response(JSON.stringify(response), {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': 'application/json',
      ...(responseSessionId ? { 'Mcp-Session-Id': responseSessionId } : {})
    }
  });
}

export async function handleOAuthTokenRequest(db: McpDb, request: Request): Promise<Response> {
  const cors = buildMcpCorsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  const ct = request.headers.get('content-type') ?? '';
  let params: Record<string, string> = {};
  if (ct.includes('application/x-www-form-urlencoded')) {
    const fd = new URLSearchParams(await request.text());
    for (const [k, v] of fd.entries()) params[k] = v;
  } else {
    try {
      const parsed = (await request.json()) as Record<string, unknown>;
      params = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v ?? '')]));
    } catch {
      return new Response(JSON.stringify({ error: 'invalid_request' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }
  }

  const basic = extractBasicClientCredentials(request);
  const clientId = basic.clientId || params.client_id || '';
  const clientSecret = basic.clientSecret || params.client_secret || undefined;
  const grantType = params.grant_type || '';

  try {
    if (grantType === 'authorization_code') {
      const token = await exchangeAuthorizationCode(db, {
        code: params.code ?? '',
        redirectUri: params.redirect_uri ?? '',
        clientId,
        clientSecret,
        codeVerifier: params.code_verifier ?? ''
      });
      return new Response(JSON.stringify(token), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json', Pragma: 'no-cache' }
      });
    }
    if (grantType === 'refresh_token') {
      const token = await refreshOAuthToken(db, {
        refreshToken: params.refresh_token ?? '',
        clientId,
        clientSecret
      });
      return new Response(JSON.stringify(token), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json', Pragma: 'no-cache' }
      });
    }
    if (grantType === 'client_credentials') {
      const token = await issueClientCredentialsToken(db, {
        clientId,
        clientSecret: clientSecret ?? '',
        requestedScope: params.scope
      });
      return new Response(JSON.stringify(token), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json', Pragma: 'no-cache' }
      });
    }
    return new Response(JSON.stringify({ error: 'unsupported_grant_type' }), {
      status: 400,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    const code = err instanceof Error ? err.message : 'invalid_request';
    return new Response(JSON.stringify({ error: code }), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }
}

export async function handleOAuthRegisterRequest(db: McpDb, request: Request): Promise<Response> {
  const cors = buildMcpCorsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const reg = await registerDynamicClient(db, body);
    return new Response(JSON.stringify(reg), {
      status: 201,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    return new Response(
      JSON.stringify({ error: 'invalid_client_metadata', error_description: err instanceof Error ? err.message : 'Failed' }),
      { status, headers: { ...cors, 'Content-Type': 'application/json' } }
    );
  }
}

export async function handleOAuthRevokeRequest(db: McpDb, request: Request): Promise<Response> {
  const cors = buildMcpCorsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const ct = request.headers.get('content-type') ?? '';
  let token = '';
  if (ct.includes('application/x-www-form-urlencoded')) {
    token = new URLSearchParams(await request.text()).get('token') ?? '';
  } else {
    try {
      const parsed = (await request.json()) as { token?: string };
      token = String(parsed.token ?? '');
    } catch {
      token = '';
    }
  }
  await revokeOAuthToken(db, token);
  return new Response(null, { status: 200, headers: cors });
}

export async function handleOAuthIntrospectRequest(db: McpDb, request: Request): Promise<Response> {
  const cors = buildMcpCorsHeaders(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  const ct = request.headers.get('content-type') ?? '';
  let token = '';
  let bodyClientId = '';
  let bodyClientSecret = '';
  if (ct.includes('application/x-www-form-urlencoded')) {
    const fd = new URLSearchParams(await request.text());
    token = fd.get('token') ?? '';
    bodyClientId = fd.get('client_id') ?? '';
    bodyClientSecret = fd.get('client_secret') ?? '';
  } else {
    try {
      const parsed = (await request.json()) as Record<string, unknown>;
      token = String(parsed.token ?? '');
      bodyClientId = String(parsed.client_id ?? '');
      bodyClientSecret = String(parsed.client_secret ?? '');
    } catch {
      token = '';
    }
  }

  let authorized = false;
  const basic = extractBasicClientCredentials(request);
  const clientId = basic.clientId || bodyClientId;
  const clientSecret = basic.clientSecret || bodyClientSecret;
  if (clientId && clientSecret) {
    const client = await getOAuthClient(db, clientId);
    if (
      client &&
      client.status === 'active' &&
      client.client_type === 'confidential' &&
      client.client_secret_sha256 &&
      timingSafeEqualStr(hashSecret(clientSecret), client.client_secret_sha256)
    ) {
      authorized = true;
    }
  }

  if (!authorized) {
    const principal = await authenticateMcpRequest(db, request);
    if (principal) authorized = true;
  }

  if (!authorized) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  const info = await introspectOAuthToken(db, token);
  return new Response(JSON.stringify(info), {
    status: 200,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}

export function buildDiscoveryResponses(request: Request) {
  const baseUrl = getPublicBaseUrl(request.url);
  return {
    protectedResource: () => getProtectedResourceMetadata(baseUrl),
    authorizationServer: () => getAuthorizationServerMetadata(baseUrl)
  };
}
