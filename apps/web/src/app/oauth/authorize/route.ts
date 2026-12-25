import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  createAuthorizationCode,
  normalizeScopes,
  permissionsToScopes,
  recordAuditLog,
  renderOAuthConsentHtml,
  resolveOrFetchClient,
  timingSafeEqualStr,
  type McpDb
} from '@qke/mcp';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { isSecureCookieContext } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CONSENT_CSRF_COOKIE = 'qke_oauth_consent_csrf';

function buildCsrfCookie(value: string, request: Request, maxAge = 600): string {
  const parts = [
    `${CONSENT_CSRF_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/oauth/authorize',
    `Max-Age=${maxAge}`,
    'HttpOnly'
  ];
  if (isSecureCookieContext(request)) {
    parts.push('Secure', 'SameSite=None');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function appendRedirectParams(redirectUri: string, params: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) {
    if (v) u.searchParams.set(k, v);
  }
  return u.toString();
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const clientId = url.searchParams.get('client_id')?.trim() ?? '';
  const redirectUri = url.searchParams.get('redirect_uri')?.trim() ?? '';
  const responseType = url.searchParams.get('response_type')?.trim() ?? '';
  const scopeParam = url.searchParams.get('scope')?.trim() ?? '';
  const state = url.searchParams.get('state')?.trim() ?? '';
  const resource = url.searchParams.get('resource')?.trim() ?? '';
  const codeChallenge = url.searchParams.get('code_challenge')?.trim() ?? '';
  const codeChallengeMethod = url.searchParams.get('code_challenge_method')?.trim() ?? '';

  if (responseType !== 'code' || !clientId || !redirectUri) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'response_type=code, client_id, and redirect_uri are required.' }, { status: 400 });
  }
  if (codeChallengeMethod !== 'S256' || codeChallenge.length < 43) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'PKCE S256 code_challenge is required.' }, { status: 400 });
  }

  const db = getDb() as unknown as McpDb;
  const client = await resolveOrFetchClient(db, clientId);
  if (!client || client.status !== 'active') {
    return NextResponse.json({ error: 'invalid_client', error_description: 'Unknown or disabled OAuth client.' }, { status: 400 });
  }
  if (!client.redirect_uris.includes(redirectUri)) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'redirect_uri is not registered for this client.' }, { status: 400 });
  }

  const user = await getCurrentUser();
  if (!user) {
    const returnTo = encodeURIComponent(`/oauth/authorize${url.search}`);
    return NextResponse.redirect(new URL(`/ar/review/morphology/login?next=${returnTo}`, url.origin));
  }

  const userScopes = new Set(permissionsToScopes(user.permissions));
  const clientScopes = new Set(client.allowed_scopes);
  const requested = normalizeScopes(scopeParam || client.allowed_scopes, client.allowed_scopes);
  const grantedScopes = requested.filter((s) => userScopes.has(s) && clientScopes.has(s));
  const finalScopes = grantedScopes.length > 0 ? grantedScopes : ['quran:read' as const];

  const csrfToken = crypto.randomBytes(24).toString('base64url');
  let redirectHost = redirectUri;
  try {
    redirectHost = new URL(redirectUri).host || new URL(redirectUri).protocol;
  } catch {
    // keep raw
  }

  const locale = url.searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const html = renderOAuthConsentHtml({
    locale,
    clientName: client.client_name,
    redirectHost,
    userEmail: user.email,
    scopes: finalScopes,
    csrfToken,
    hiddenFields: {
      client_id: client.client_id,
      redirect_uri: redirectUri,
      scope: finalScopes.join(' '),
      state,
      resource,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256'
    }
  });

  const response = new NextResponse(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
  response.headers.append('Set-Cookie', buildCsrfCookie(csrfToken, request));
  return response;
}

export async function POST(request: Request) {
  const form = await request.formData();
  const csrfField = String(form.get('csrf_token') ?? '');
  const csrfCookie = (await cookies()).get(CONSENT_CSRF_COOKIE)?.value ?? '';
  if (!csrfField || !csrfCookie || !timingSafeEqualStr(csrfField, decodeURIComponent(csrfCookie))) {
    return NextResponse.json({ error: 'invalid_csrf_token' }, { status: 403 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const decision = String(form.get('decision') ?? 'deny');
  const clientId = String(form.get('client_id') ?? '');
  const redirectUri = String(form.get('redirect_uri') ?? '');
  const scopeStr = String(form.get('scope') ?? '');
  const state = String(form.get('state') ?? '');
  const resource = String(form.get('resource') ?? '');
  const codeChallenge = String(form.get('code_challenge') ?? '');

  const db = getDb() as unknown as McpDb;
  const client = await resolveOrFetchClient(db, clientId);
  if (!client || client.status !== 'active' || !client.redirect_uris.includes(redirectUri)) {
    return NextResponse.json({ error: 'invalid_client' }, { status: 400 });
  }

  if (decision !== 'allow') {
    await recordAuditLog(db, {
      actorUserId: user.id,
      actorLabel: user.displayName,
      authMethod: 'oauth2',
      clientName: client.client_name,
      toolName: 'oauth_authorize',
      actionKind: 'oauth_consent',
      outcome: 'denied',
      errorMessage: 'User denied authorization.'
    });
    const denyRes = NextResponse.redirect(
      appendRedirectParams(redirectUri, { error: 'access_denied', state }),
      { status: 302 }
    );
    denyRes.headers.append('Set-Cookie', buildCsrfCookie('', request, 0));
    return denyRes;
  }

  const userScopes = new Set(permissionsToScopes(user.permissions));
  const clientScopes = new Set(client.allowed_scopes);
  const finalScopes = normalizeScopes(scopeStr, ['quran:read']).filter((s) => userScopes.has(s) && clientScopes.has(s));
  const code = await createAuthorizationCode(db, {
    clientId: client.client_id,
    userId: user.id,
    redirectUri,
    scopes: finalScopes.length > 0 ? finalScopes : ['quran:read'],
    resource: resource || null,
    codeChallenge,
    codeChallengeMethod: 'S256'
  });

  await recordAuditLog(db, {
    actorUserId: user.id,
    actorLabel: user.displayName,
    authMethod: 'oauth2',
    clientName: client.client_name,
    toolName: 'oauth_authorize',
    actionKind: 'oauth_consent',
    scopes: finalScopes,
    outcome: 'ok'
  });

  const okRes = NextResponse.redirect(
    appendRedirectParams(redirectUri, { code, state }),
    { status: 302 }
  );
  okRes.headers.append('Set-Cookie', buildCsrfCookie('', request, 0));
  return okRes;
}
