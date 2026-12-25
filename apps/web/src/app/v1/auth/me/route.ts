import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const reviewer = await authenticateBearer(request);
    if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    return NextResponse.json({ reviewer }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Authentication check failed.' }, { status: 500 });
  }
}
