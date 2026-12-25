import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, clearSessionCookie, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export async function POST(request: Request) {
  if (!verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      await fetch(`${API}/v1/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    } catch { /* clear the browser session even if the API is temporarily unavailable */ }
  }
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  clearSessionCookie(response, request);
  return response;
}
