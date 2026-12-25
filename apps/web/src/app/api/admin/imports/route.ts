import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

async function proxy(method: 'GET' | 'POST', request?: Request) {
  if (method === 'POST' && request && !verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  const token = (await cookies()).get('qke_reviewer_session')?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: BodyInit | undefined;
  if (method === 'POST' && request) {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('multipart/form-data')) {
      body = await request.formData();
    } else {
      headers['Content-Type'] = 'application/json';
      body = await request.text();
    }
  }

  try {
    const response = await fetch(`${API}/v1/admin/imports`, {
      method,
      headers,
      body,
      cache: 'no-store'
    });
    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Import service unavailable.' }, { status: 502 });
  }
}

export async function GET() {
  return proxy('GET');
}

export async function POST(request: Request) {
  return proxy('POST', request);
}
