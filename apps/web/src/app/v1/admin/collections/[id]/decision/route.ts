import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import { canManageCollections, isValidReviewTransitionStatus } from '@/lib/qke-patterns';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageCollections(reviewer.permissions)) {
    return NextResponse.json({ error: 'Collection management permission required.' }, { status: 403 });
  }
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid collection id.' }, { status: 400 });

  let body: { reviewStatus?: unknown; rationale?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const status = typeof body.reviewStatus === 'string' ? body.reviewStatus : '';
  const rationale = typeof body.rationale === 'string' ? body.rationale.trim() : '';
  if (!isValidReviewTransitionStatus(status)) {
    return NextResponse.json({ error: 'Unsupported review status.' }, { status: 400 });
  }
  if (rationale.length < 10 || rationale.length > 4000) {
    return NextResponse.json({ error: 'Rationale must contain 10..4000 characters.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const result = await db.withTransaction(async (client) => {
      const found = await client.query<{ review_status: string; parent_collection_id: string | null }>(
        'SELECT review_status,parent_collection_id FROM qke_pattern_collections WHERE id=$1 FOR UPDATE', [id]
      );
      if (!found.rowCount) return { status: 404 as const, error: 'Collection not found.' };
      const previous = found.rows[0].review_status;
      const parentId = found.rows[0].parent_collection_id;
      if (['approved','published'].includes(status) && parentId) {
        const parent = await client.query<{ review_status: string }>(
          'SELECT review_status FROM qke_pattern_collections WHERE id=$1 FOR UPDATE', [parentId]
        );
        if (!parent.rowCount || !['approved','published'].includes(parent.rows[0].review_status)) {
          return { status: 409 as const, error: 'Approve or publish the parent pattern group first.' };
        }
      }
      if (!['approved','published'].includes(status)) {
        const children = await client.query(
          `SELECT id FROM qke_pattern_collections WHERE parent_collection_id=$1
           AND review_status IN ('approved','published') LIMIT 1`, [id]
        );
        if (children.rowCount) return { status: 409 as const, error: 'Unpublish approved child groups before changing this parent.' };
      }
      const now = new Date().toISOString();
      await client.query('UPDATE qke_pattern_collections SET review_status=$1,updated_at=$2 WHERE id=$3', [status,now,id]);
      await client.query(
        `INSERT INTO qke_pattern_collection_review_events
         (id,collection_id,previous_status,new_status,reviewer_user_id,reviewer_label,rationale,metadata,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [newUuid(),id,previous,status,reviewer.id,reviewer.displayName,rationale,{source:'single_review'},now]
      );
      return { status: 200 as const, reviewStatus: status, previousStatus: previous };
    });
    if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not record collection review.' }, { status: 500 });
  }
}
