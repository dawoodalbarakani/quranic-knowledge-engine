import { NextResponse } from 'next/server';

const COOKIE = 'qke_reviewer_session';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://localhost:3000';

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || typeof (body as {email?:unknown}).email !== 'string' || typeof (body as {password?:unknown}).password !== 'string') {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
  }
  try {
    const upstream = await fetch(`${API}/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), cache: 'no-store'
    });
    if (!upstream.ok) return NextResponse.json({ error: upstream.status === 429 ? 'Too many attempts. Try again later.' : 'Invalid email or password.' }, { status: upstream.status });
    const data = await upstream.json() as { accessToken?: string; expiresAt?: string; reviewer?: { id: string; email: string; displayName: string } };
    if (!data.accessToken || !data.reviewer) return NextResponse.json({ error: 'Authentication service returned an invalid response.' }, { status: 502 });
    const response = NextResponse.json({ reviewer: data.reviewer });
    response.cookies.set(COOKIE, data.accessToken, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax',
      path: '/', maxAge: 8 * 60 * 60
    });
    return response;
  } catch {
    return NextResponse.json({ error: 'Reviewer service is unavailable.' }, { status: 503 });
  }
}
