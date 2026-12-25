import type { NextResponse } from 'next/server';

export const SESSION_COOKIE = 'qke_reviewer_session';
export const SESSION_MAX_AGE = 8 * 60 * 60;

/**
 * Determine whether the incoming request is in an HTTPS/iframe/production context
 * where cross-site embedded cookies require `Secure; SameSite=None; Partitioned`.
 * Checks both forwarded headers and browser Origin/Referer because upstream
 * containers behind TLS-terminating proxies may rewrite X-Forwarded-Proto to http.
 */
export function isSecureCookieContext(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto === 'https') return true;
  if (request.headers.get('x-forwarded-ssl')?.trim().toLowerCase() === 'on') return true;
  if (request.url.startsWith('https://')) return true;
  const origin = request.headers.get('origin') ?? '';
  if (origin.startsWith('https://')) return true;
  const referer = request.headers.get('referer') ?? '';
  if (referer.startsWith('https://')) return true;
  return process.env.NODE_ENV === 'production';
}

export function buildSessionCookieHeader(
  token: string,
  request: Request,
  maxAge: number = SESSION_MAX_AGE
): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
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

export function setSessionCookie(
  response: NextResponse,
  token: string,
  request: Request,
  maxAge: number = SESSION_MAX_AGE
): void {
  response.headers.append('Set-Cookie', buildSessionCookieHeader(token, request, maxAge));
}

export function clearSessionCookie(response: NextResponse, request: Request): void {
  setSessionCookie(response, '', request, 0);
}

/**
 * Enforce same-origin checks on cookie-authenticated state-changing requests
 * so `SameSite=None; Partitioned` cookies inside preview iframes remain protected
 * against cross-site request forgery.
 */
export function verifySameOriginMutation(request: Request): boolean {
  const expectedHost = (
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    request.headers.get('host')?.trim() ||
    ''
  ).toLowerCase();

  const origin = request.headers.get('origin')?.trim();
  if (origin) {
    if (!expectedHost || origin === 'null') return false;
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get('referer')?.trim();
  if (referer) {
    if (!expectedHost) return false;
    try {
      return new URL(referer).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  if (request.headers.get('x-requested-with')?.trim()) return true;
  const fetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (fetchSite === 'same-origin' || fetchSite === 'none') return true;
  return false;
}
