import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/qke-validation';
import { verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  if (!verifySameOriginMutation(request)) {
    return NextResponse.json({ error: 'Cross-origin request denied.' }, { status: 403 });
  }
  const token = (await cookies()).get('qke_reviewer_session')?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const { userId } = await context.params;
  if (!isUuid(userId)) {
    return NextResponse.json({ error: 'Invalid user id.' }, { status: 400 });
  }

  try {
    const body = await request.text();
    const response = await fetch(`${API}/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body,
      cache: 'no-store'
    });
    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'User management service unavailable.' }, { status: 502 });
  }
}
