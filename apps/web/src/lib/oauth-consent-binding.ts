import crypto from 'node:crypto';

export const CONSENT_BINDING_COOKIE = 'qke_oauth_consent_binding';

export interface OAuthConsentRequestBinding {
  response_type: string;
  client_id: string;
  redirect_uri: string;
  state: string;
  resource: string;
  code_challenge: string;
  code_challenge_method: string;
  scope: string;
}

export function digestOAuthConsentRequest(value: OAuthConsentRequestBinding): string {
  const canonical = [
    value.response_type,
    value.client_id,
    value.redirect_uri,
    value.state,
    value.resource,
    value.code_challenge,
    value.code_challenge_method,
    value.scope
  ];
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('base64url');
}

export function buildConsentBindingCookie(value: string, request: Request, maxAge = 600): string {
  const parts = [
    `${CONSENT_BINDING_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/oauth',
    `Max-Age=${maxAge}`,
    'HttpOnly'
  ];
  if (maxAge <= 0) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const secure = forwardedProto === 'https' || new URL(request.url).protocol === 'https:';
  if (secure) parts.push('Secure', 'SameSite=None', 'Partitioned');
  else parts.push('SameSite=Lax');
  return parts.join('; ');
}
