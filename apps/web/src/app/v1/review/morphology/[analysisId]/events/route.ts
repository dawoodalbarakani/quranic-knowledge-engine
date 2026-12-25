import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ analysisId: string }> }
) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.morphology.review.read')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  const { analysisId } = await context.params;
  if (!isUuid(analysisId)) {
    return NextResponse.json({ error: 'Invalid analysis id.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const result = await db.query(
      `SELECT id, analysis_id, previous_status, new_status, reviewer_user_id, reviewer_label, rationale, source_reference_id, created_at
       FROM qke_morphology_review_events
       WHERE analysis_id = $1
       ORDER BY created_at DESC, id DESC`,
      [analysisId]
    );
    return NextResponse.json({ analysisId, events: result.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load review history.' }, { status: 500 });
  }
}
