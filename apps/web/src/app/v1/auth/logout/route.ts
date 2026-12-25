import { NextResponse } from 'next/server';
import { authenticateBearer, revokeSession } from '@/lib/qke-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const reviewer = await authenticateBearer(request);
    if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    await revokeSession(reviewer.sessionId);
    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json({ error: 'Logout failed.' }, { status: 500 });
  }
}
