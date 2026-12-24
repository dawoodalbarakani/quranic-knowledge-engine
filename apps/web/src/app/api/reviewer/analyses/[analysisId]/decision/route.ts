import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

const COOKIE = 'qke_reviewer_session';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://localhost:3000';

export async function POST(request: Request, { params }: { params: Promise<{ analysisId: string }> }) {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  const { analysisId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(analysisId)) return NextResponse.json({ error: 'Invalid analysis identifier.' }, { status: 400 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }
  try {
    const upstream = await fetch(`${API}/v1/review/morphology/${analysisId}/decision`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), cache: 'no-store'
    });
    return NextResponse.json(await upstream.json(), { status: upstream.status });
  } catch {
    return NextResponse.json({ error: 'Reviewer service is unavailable.' }, { status: 503 });
  }
}
