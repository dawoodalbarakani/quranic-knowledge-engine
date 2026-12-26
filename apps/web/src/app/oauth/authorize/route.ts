import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  createAuthorizationCode,
  normalizeScopes,
  permissionsToScopes,
  recordAuditLog,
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

function getExternalOrigin(request: Request): string {
  const fwdHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = fwdHost || request.headers.get('host')?.trim();
  const fwdProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (host) {
    const proto = fwdProto || (isSecureCookieContext(request) ? 'https' : 'http');
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}

function buildCsrfCookie(value: string, request: Request, maxAge = 600): string {
  const parts = [
    `${CONSENT_CSRF_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/oauth',
    `Max-Age=${maxAge}`,
    'HttpOnly'
  ];
  if (maxAge <= 0) {
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (isSecureCookieContext(request)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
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
  const externalOrigin = getExternalOrigin(request);
  const clientId = url.searchParams.get('client_id')?.trim() ?? '';
  const redirectUri = url.searchParams.get('redirect_uri')?.trim() ?? '';
  const responseType = url.searchParams.get('response_type')?.trim() ?? '';
  const codeChallenge = url.searchParams.get('code_challenge')?.trim() ?? '';
  const codeChallengeMethod = url.searchParams.get('code_challenge_method')?.trim() ?? '';

  if (responseType !== 'code' || !clientId || !redirectUri) {
    return NextResponse.json(
      { error: 'invalid_request', error_description: 'response_type=code, client_id, and redirect_uri are required.' },
      { status: 400 }
    );
  }
  if (codeChallengeMethod !== 'S256' || codeChallenge.length < 43) {
    return NextResponse.json(
      { error: 'invalid_request', error_description: 'PKCE S256 code_challenge is required.' },
      { status: 400 }
    );
  }

  const db = getDb() as unknown as McpDb;
  const client = await resolveOrFetchClient(db, clientId);
  if (!client || client.status !== 'active') {
    return NextResponse.json(
      { error: 'invalid_client', error_description: 'Unknown or disabled OAuth client.' },
      { status: 400 }
    );
  }
  if (!client.redirect_uris.includes(redirectUri)) {
    return NextResponse.json(
      { error: 'invalid_redirect_uri', error_description: 'redirect_uri is not registered for this client.' },
      { status: 400 }
    );
  }

  const locale = url.searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const user = await getCurrentUser();
  if (!user) {
    const returnTo = encodeURIComponent(`/oauth/authorize${url.search}`);
    return NextResponse.redirect(new URL(`/${locale}/review/morphology/login?next=${returnTo}`, externalOrigin));
  }

  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const consentUrl = new URL(`/oauth/consent${url.search}`, externalOrigin);
  const response = NextResponse.redirect(consentUrl, { status: 302 });
  response.headers.set('Cache-Control', 'no-store');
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

  const selectionSubmitted = String(form.get('scope_selection_submitted') ?? '') === '1';
  const submittedScopes = form.getAll('scopes').map((v) => String(v).trim()).filter(Boolean);
  const scopeInput = selectionSubmitted
    ? submittedScopes
    : submittedScopes.length > 0
      ? submittedScopes
      : String(form.get('scope') ?? '');

  const normalized = normalizeScopes(scopeInput, []);
  const finalScopes = normalized.filter((s) => userScopes.has(s) && clientScopes.has(s));

  if (finalScopes.length === 0) {
    await recordAuditLog(db, {
      actorUserId: user.id,
      actorLabel: user.displayName,
      authMethod: 'oauth2',
      clientName: client.client_name,
      toolName: 'oauth_authorize',
      actionKind: 'oauth_consent',
      outcome: 'denied',
      errorMessage: 'No valid scopes selected.'
    });
    const noScopeRes = NextResponse.redirect(
      appendRedirectParams(redirectUri, { error: 'access_denied', error_description: 'No scopes selected', state }),
      { status: 302 }
    );
    noScopeRes.headers.append('Set-Cookie', buildCsrfCookie('', request, 0));
    return noScopeRes;
  }

  const code = await createAuthorizationCode(db, {
    clientId: client.client_id,
    userId: user.id,
    redirectUri,
    scopes: finalScopes,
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
