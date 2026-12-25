import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { needsInitialSetup } from '@/lib/qke-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    const ok = await db.health();
    const needsSetup = ok ? await needsInitialSetup() : false;
    return NextResponse.json(
      { status: ok ? 'ok' : 'degraded', driver: db.driver, needsSetup },
      { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[qke-health]', error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    return NextResponse.json(
      { status: 'error', error: 'Database unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
