import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  analyzeOAuthConsentRequest,
  renderOAuthConsentHtml,
  resolveOrFetchClient,
  type McpDb
} from '@qke/mcp';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { CONSENT_BINDING_COOKIE, digestOAuthConsentRequest } from '@/lib/oauth-consent-binding';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CONSENT_CSRF_COOKIE = 'qke_oauth_consent_csrf';

function getExternalOrigin(request: Request): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host')?.trim();
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (host) {
    const protocol = forwardedProto || new URL(request.url).protocol.replace(':', '');
    return `${protocol}://${host}`;
  }
  return new URL(request.url).origin;
}

function readCsrfCookie(value: string | undefined): string {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

function errorResponse(error: string, description: string, status: number) {
  return NextResponse.json({ error, error_description: description }, { status });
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
    return errorResponse(
      'invalid_request',
      'response_type=code, client_id, and redirect_uri are required.',
      400
    );
  }
  if (codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) {
    return errorResponse('invalid_request', 'PKCE S256 code_challenge is required.', 400);
  }

  const db = getDb() as unknown as McpDb;
  const client = await resolveOrFetchClient(db, clientId);
  if (!client || client.status !== 'active') {
    return errorResponse('invalid_client', 'Unknown or disabled OAuth client.', 400);
  }
  if (!client.redirect_uris.includes(redirectUri)) {
    return errorResponse('invalid_redirect_uri', 'redirect_uri is not registered for this client.', 400);
  }

  const cookieStore = await cookies();
  const csrfToken = readCsrfCookie(cookieStore.get(CONSENT_CSRF_COOKIE)?.value);
  const bindingCookie = cookieStore.get(CONSENT_BINDING_COOKIE)?.value ?? '';
  const expectedBinding = digestOAuthConsentRequest({
    response_type: responseType,
    client_id: clientId,
    redirect_uri: redirectUri,
    state: url.searchParams.get('state') ?? '',
    resource: url.searchParams.get('resource') ?? '',
    code_challenge: codeChallenge,
    code_challenge_method: codeChallengeMethod,
    scope: url.searchParams.get('scope') ?? ''
  });
  if (!csrfToken || !bindingCookie || bindingCookie !== expectedBinding) {
    return NextResponse.redirect(
      new URL(`/oauth/authorize${url.search}`, externalOrigin),
      { status: 302 }
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL(`/oauth/authorize${url.search}`, externalOrigin),
      { status: 302 }
    );
  }

  const localeHint = (url.searchParams.get('ui_locales') || url.searchParams.get('lang') || '').toLowerCase();
  const locale: 'ar' | 'en' = localeHint.startsWith('en') ? 'en' : 'ar';
  const requestedScopeString = url.searchParams.get('scope') ?? '';
  const analysis = analyzeOAuthConsentRequest({
    client,
    userPermissions: user.permissions,
    requestedScopeString,
    redirectUri
  });

  const html = renderOAuthConsentHtml({
    locale,
    clientName: client.client_name,
    clientId: client.client_id,
    registrationSource: client.registration_source,
    warnings: analysis.warnings,
    redirectHost: analysis.redirectHost,
    userEmail: user.email,
    scopes: analysis.availableScopes.map((scope) => scope.scope),
    csrfToken,
    hiddenFields: {
      client_id: client.client_id,
      redirect_uri: redirectUri,
      state: url.searchParams.get('state') ?? '',
      resource: url.searchParams.get('resource') ?? '',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      scope: requestedScopeString,
      response_type: 'code'
    }
  });

  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}
