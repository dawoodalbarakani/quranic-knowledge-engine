import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { canManageCollections } from '@/lib/qke-patterns';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await authenticateBearer(request);
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageCollections(user.permissions)) return NextResponse.json({ error: 'Collection management permission required.' }, { status: 403 });
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid collection id.' }, { status: 400 });
  try {
    const db = getDb();
    const result = await db.query(
      `SELECT id,previous_status,new_status,reviewer_label,rationale,metadata,created_at
       FROM qke_pattern_collection_review_events WHERE collection_id=$1
       ORDER BY created_at DESC,id DESC LIMIT 100`, [id]
    );
    return NextResponse.json({ events: result.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load review history.' }, { status: 500 });
  }
}
