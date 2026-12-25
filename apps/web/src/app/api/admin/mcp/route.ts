import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

async function proxy(method: 'GET' | 'POST', request: Request) {
  if (method === 'POST' && !verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const url = new URL(request.url);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: string | undefined;
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    body = await request.text();
  }

  try {
    const upstream = await fetch(`${API}/v1/admin/mcp${url.search}`, {
      method,
      headers,
      body,
      cache: 'no-store'
    });
    const payload = await upstream.json();
    return NextResponse.json(payload, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'MCP admin service unavailable.' }, { status: 502 });
  }
}

export async function GET(request: Request) {
  return proxy('GET', request);
}

export async function POST(request: Request) {
  return proxy('POST', request);
}
