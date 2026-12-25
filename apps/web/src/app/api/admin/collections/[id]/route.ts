import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

async function proxy(
  method: 'PATCH' | 'DELETE',
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const { id } = await context.params;
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: string | undefined;
  if (method === 'PATCH') {
    headers['Content-Type'] = 'application/json';
    body = await request.text();
  }

  try {
    const upstream = await fetch(`${API}/v1/admin/collections/${encodeURIComponent(id)}`, {
      method,
      headers,
      body,
      cache: 'no-store'
    });
    const payload = await upstream.json();
    return NextResponse.json(payload, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Collections service unavailable.' }, { status: 502 });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return proxy('PATCH', request, context);
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return proxy('DELETE', request, context);
}
