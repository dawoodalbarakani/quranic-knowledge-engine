import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import { canManageCollections, isValidReviewTransitionStatus } from '@/lib/qke-patterns';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!canManageCollections(reviewer.permissions)) {
    return NextResponse.json({ error: 'Collection management permission required.' }, { status: 403 });
  }

  let body: { ids?: unknown; reviewStatus?: unknown; rationale?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((id): id is string => typeof id === 'string'))] : [];
  const status = typeof body.reviewStatus === 'string' ? body.reviewStatus : '';
  const rationale = typeof body.rationale === 'string' ? body.rationale.trim() : '';
  if (!ids.length || ids.length > 100 || ids.some((id) => !isUuid(id))) {
    return NextResponse.json({ error: 'Select between 1 and 100 valid collection IDs.' }, { status: 400 });
  }
  if (!isValidReviewTransitionStatus(status)) {
    return NextResponse.json({ error: 'Unsupported review status.' }, { status: 400 });
  }
  if (rationale.length < 10 || rationale.length > 4000) {
    return NextResponse.json({ error: 'Rationale must contain 10..4000 characters.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const result = await db.withTransaction(async (client) => {
      const locked = await client.query<{
        id: string; review_status: string; parent_collection_id: string | null;
      }>(
        `SELECT id,review_status,parent_collection_id
         FROM qke_pattern_collections WHERE id=ANY($1::uuid[])
         ORDER BY token_count NULLS FIRST,title_ar FOR UPDATE`,
        [ids]
      );
      if (locked.rowCount !== ids.length) {
        throw new Error('One or more selected collections were not found.');
      }
      const byId = new Map(locked.rows.map((row) => [row.id, row]));
      const ordered = [...locked.rows].sort((a,b) => {
        const depth = (row: typeof a): number => {
          let d=0, parent=row.parent_collection_id, seen=new Set<string>();
          while (parent && byId.has(parent) && !seen.has(parent)) {
            seen.add(parent); d++; parent=byId.get(parent)?.parent_collection_id ?? null;
          }
          return d;
        };
        return depth(a)-depth(b);
      });
      const now = new Date().toISOString();
      for (const row of ordered) {
        if (status === 'approved' || status === 'published') {
          if (row.parent_collection_id) {
            const parent = await client.query<{ review_status: string }>(
              'SELECT review_status FROM qke_pattern_collections WHERE id=$1 FOR UPDATE',
              [row.parent_collection_id]
            );
            if (!parent.rowCount || !['approved','published'].includes(parent.rows[0].review_status)) {
              throw new Error(`Parent group must be approved first: ${row.parent_collection_id}`);
            }
          }
        } else {
          const children = await client.query(
            `SELECT id FROM qke_pattern_collections
             WHERE parent_collection_id=$1 AND review_status IN ('approved','published') LIMIT 1`,
            [row.id]
          );
          if (children.rowCount) throw new Error(`Unpublish approved child groups first: ${row.id}`);
        }
        await client.query(
          'UPDATE qke_pattern_collections SET review_status=$1,updated_at=$2 WHERE id=$3',
          [status, now, row.id]
        );
        await client.query(
          `INSERT INTO qke_pattern_collection_review_events
           (id,collection_id,previous_status,new_status,reviewer_user_id,reviewer_label,rationale,metadata,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [newUuid(), row.id, row.review_status, status, reviewer.id, reviewer.displayName, rationale,
           { source: 'bulk_review', selected_count: ids.length }, now]
        );
      }
      return { updated: ordered.length, reviewStatus: status };
    });
    return NextResponse.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Bulk review failed.' },
      { status: 409 }
    );
  }
}
