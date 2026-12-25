import http from 'node:http';
import readline from 'node:readline';
import { authenticateMcpRequest } from './auth.js';
import { createStandaloneDb } from './db.js';
import {
  getAuthorizationServerMetadata,
  getProtectedResourceMetadata,
  getPublicBaseUrl
} from './oauth.js';
import {
  handleJsonRpcMessage,
  handleMcpHttpRequest,
  handleOAuthIntrospectRequest,
  handleOAuthRegisterRequest,
  handleOAuthRevokeRequest,
  handleOAuthTokenRequest
} from './server.js';
import { permissionsToScopes } from './types.js';

const args = new Set(process.argv.slice(2));
const db = createStandaloneDb();

async function runStdio() {
  const token = process.env.QKE_MCP_API_KEY || process.env.QKE_MCP_TOKEN || '';
  if (!token) {
    process.stderr.write('Error: QKE_MCP_API_KEY or QKE_MCP_TOKEN is required for --stdio mode.\n');
    process.exit(1);
  }
  const req = new Request('http://127.0.0.1/mcp', {
    headers: token.startsWith('midad_sk_') ? { 'X-API-Key': token } : { Authorization: `Bearer ${token}` }
  });
  const principal = await authenticateMcpRequest(db, req);
  if (!principal) {
    process.stderr.write('Error: Invalid or revoked MCP credential for stdio transport.\n');
    process.exit(1);
  }
  // Ensure scopes are bounded
  if (principal.scopes.length === 0) {
    principal.scopes = permissionsToScopes(principal.permissions);
  }
  const baseUrl = getPublicBaseUrl();

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const { response } = await handleJsonRpcMessage(db, principal, parsed, baseUrl);
      if (response) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`
      );
    }
  });
}

async function runHttp() {
  const port = Number(process.env.QKE_MCP_PORT || 3100);
  const host = process.env.QKE_MCP_HOST || '0.0.0.0';

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || `127.0.0.1:${port}`}`);
    const baseUrl = getPublicBaseUrl(url.toString());

    const writeJson = (status: number, payload: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(payload));
    };

    if (url.pathname === '/health') {
      const ok = await db.health();
      return writeJson(ok ? 200 : 503, { status: ok ? 'ok' : 'error', driver: db.driver });
    }
    if (url.pathname === '/.well-known/oauth-protected-resource' || url.pathname === '/.well-known/oauth-protected-resource/mcp') {
      return writeJson(200, getProtectedResourceMetadata(baseUrl));
    }
    if (url.pathname === '/.well-known/oauth-authorization-server' || url.pathname === '/.well-known/openid-configuration') {
      return writeJson(200, getAuthorizationServerMetadata(baseUrl));
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const bodyBuffer = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) v.forEach((item) => headers.append(k, String(item)));
      else if (typeof v === 'string') headers.set(k, v);
    }
    const webReq = new Request(url.toString(), {
      method: req.method,
      headers,
      body: ['GET', 'HEAD', 'OPTIONS', 'DELETE'].includes(req.method || 'GET') ? undefined : bodyBuffer
    });

    let webRes: Response;
    if (url.pathname === '/mcp') webRes = await handleMcpHttpRequest(db, webReq);
    else if (url.pathname === '/oauth/token') webRes = await handleOAuthTokenRequest(db, webReq);
    else if (url.pathname === '/oauth/register') webRes = await handleOAuthRegisterRequest(db, webReq);
    else if (url.pathname === '/oauth/revoke') webRes = await handleOAuthRevokeRequest(db, webReq);
    else if (url.pathname === '/oauth/introspect') webRes = await handleOAuthIntrospectRequest(db, webReq);
    else {
      return writeJson(404, { error: 'Not found' });
    }

    res.statusCode = webRes.status;
    webRes.headers.forEach((v, k) => res.setHeader(k, v));
    const buf = Buffer.from(await webRes.arrayBuffer());
    res.end(buf);
  });

  server.listen(port, host, () => {
    process.stdout.write(`[qke-mcp] Streamable HTTP server listening on http://${host}:${port}/mcp\n`);
  });
}

if (args.has('--stdio')) {
  void runStdio();
} else {
  void runHttp();
}
