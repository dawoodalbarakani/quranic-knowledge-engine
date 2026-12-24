import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

const COOKIE = 'qke_reviewer_session';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://localhost:3000';

export async function GET(request: Request) {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  const url = new URL(request.url);
  const status = url.searchParams.get('status') ?? 'unreviewed';
  const limit = url.searchParams.get('limit') ?? '50';
  const offset = url.searchParams.get('offset') ?? '0';
  try {
    const upstream = await fetch(`${API}/v1/review/morphology?${new URLSearchParams({ status, limit, offset })}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store'
    });
    return NextResponse.json(await upstream.json(), { status: upstream.status });
  } catch {
    return NextResponse.json({ error: 'Reviewer service is unavailable.' }, { status: 503 });
  }
}
