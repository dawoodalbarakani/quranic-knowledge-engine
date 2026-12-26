import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

async function proxy(method: 'GET' | 'POST', request: Request, context: { params: Promise<{ id: string }> }, suffix: string) {
  if (method === 'POST' && !verifySameOriginMutation(request)) return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  const { id } = await context.params;
  try {
    const upstream = await fetch(`${API}/v1/admin/collections/${encodeURIComponent(id)}/${suffix}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      ...(method === 'POST' ? { body: await request.text() } : {}), cache: 'no-store'
    });
    return NextResponse.json(await upstream.json(), { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
  } catch { return NextResponse.json({ error: 'Collections service unavailable.' }, { status: 502 }); }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) { return proxy('POST', request, context, 'decision'); }
