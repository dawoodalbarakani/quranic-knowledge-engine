import { NextResponse } from 'next/server';
import { loginReviewer } from '@/lib/qke-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const input = body as { email?: unknown; password?: unknown };
  if (
    typeof input?.email !== 'string' ||
    input.email.length > 320 ||
    typeof input?.password !== 'string' ||
    input.password.length > 1024
  ) {
    return NextResponse.json({ error: 'A valid email and password are required.' }, { status: 400 });
  }
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') ?? undefined;
    const session = await loginReviewer(input.email, input.password, userAgent, ip);
    return NextResponse.json(session, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const status = (error as { status?: number })?.status ?? 500;
    const message = status < 500 && error instanceof Error ? error.message : 'Authentication failed.';
    return NextResponse.json({ error: message }, { status });
  }
}
