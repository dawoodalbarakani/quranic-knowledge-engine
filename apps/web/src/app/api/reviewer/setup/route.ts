import { NextResponse } from 'next/server';
import { setSessionCookie, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export async function GET() {
  try {
    const upstream = await fetch(`${API}/v1/auth/setup`, { cache: 'no-store' });
    const payload = await upstream.json().catch(() => ({ needsSetup: false }));
    return NextResponse.json(payload, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Reviewer service is unavailable.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  try {
    const upstream = await fetch(`${API}/v1/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store'
    });
    const data = await upstream.json().catch(() => ({ error: 'Invalid upstream response.' })) as {
      accessToken?: string;
      reviewer?: { id: string; email: string; displayName: string };
      error?: string;
    };
    if (!upstream.ok) {
      return NextResponse.json({ error: data.error ?? 'Setup failed.' }, { status: upstream.status });
    }
    if (!data.accessToken || !data.reviewer) {
      return NextResponse.json({ error: 'Setup service returned an invalid response.' }, { status: 502 });
    }
    const response = NextResponse.json(
      { reviewer: data.reviewer },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
    setSessionCookie(response, data.accessToken, request);
    return response;
  } catch {
    return NextResponse.json({ error: 'Reviewer service is unavailable.' }, { status: 503 });
  }
}
