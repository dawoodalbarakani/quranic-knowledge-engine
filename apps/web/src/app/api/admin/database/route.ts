import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

async function proxy(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', request: Request) {
  if (method !== 'GET' && !verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const url = new URL(request.url);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: string | undefined;
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    body = await request.text();
  }

  try {
    const upstream = await fetch(`${API}/v1/admin/database${url.search}`, {
      method,
      headers,
      body,
      cache: 'no-store'
    });
    const text = await upstream.text();
    const outHeaders = new Headers({
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    const cd = upstream.headers.get('content-disposition');
    if (cd) outHeaders.set('Content-Disposition', cd);
    if (url.searchParams.get('action') === 'export') outHeaders.set('Content-Disposition', 'attachment; filename="midad-db-snapshot.json"');
    return new NextResponse(text, { status: upstream.status, headers: outHeaders });
  } catch {
    return NextResponse.json({ error: 'Database admin service unavailable.' }, { status: 502 });
  }
}

export async function GET(request: Request) {
  return proxy('GET', request);
}

export async function POST(request: Request) {
  return proxy('POST', request);
}

export async function PATCH(request: Request) {
  return proxy('PATCH', request);
}

export async function DELETE(request: Request) {
  return proxy('DELETE', request);
}
