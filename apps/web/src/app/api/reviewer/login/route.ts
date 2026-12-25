import { NextResponse } from 'next/server';
import { setSessionCookie, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export async function POST(request: Request) {
  if (!verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || typeof (body as {email?:unknown}).email !== 'string' || typeof (body as {password?:unknown}).password !== 'string') {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
  }
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const ua = request.headers.get('user-agent');
    if (ua) headers['user-agent'] = ua;
    const xff = request.headers.get('x-forwarded-for');
    if (xff) headers['x-forwarded-for'] = xff;

    const upstream = await fetch(`${API}/v1/auth/login`, {
      method: 'POST', headers,
      body: JSON.stringify(body), cache: 'no-store'
    });
    if (!upstream.ok) return NextResponse.json({ error: upstream.status === 429 ? 'Too many attempts. Try again later.' : 'Invalid email or password.' }, { status: upstream.status });
    const data = await upstream.json() as { accessToken?: string; expiresAt?: string; reviewer?: { id: string; email: string; displayName: string } };
    if (!data.accessToken || !data.reviewer) return NextResponse.json({ error: 'Authentication service returned an invalid response.' }, { status: 502 });
    const response = NextResponse.json({ reviewer: data.reviewer }, { headers: { 'Cache-Control': 'no-store' } });
    setSessionCookie(response, data.accessToken, request);
    return response;
  } catch {
    return NextResponse.json({ error: 'Reviewer service is unavailable.' }, { status: 503 });
  }
}
