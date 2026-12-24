import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

const COOKIE = 'qke_reviewer_session';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://localhost:3000';

export async function GET() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const upstream = await fetch(`${API}/v1/auth/me`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!upstream.ok) return NextResponse.json({ error: 'Session expired.' }, { status: upstream.status });
    return NextResponse.json(await upstream.json());
  } catch {
    return NextResponse.json({ error: 'Reviewer service is unavailable.' }, { status: 503 });
  }
}
