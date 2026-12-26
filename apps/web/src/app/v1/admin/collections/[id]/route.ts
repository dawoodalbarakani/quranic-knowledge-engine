import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { canManageCollections, isValidReviewTransitionStatus } from '@/lib/qke-patterns';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

async function requireManager(request: Request) {
  const user = await authenticateBearer(request);
  if (!user) return { error: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }) };
  if (!canManageCollections(user.permissions)) {
    return { error: NextResponse.json({ error: 'Collection management permission required.' }, { status: 403 }) };
  }
  return { user };
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireManager(request);
  if ('error' in auth) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid collection id.' }, { status: 400 });

  let body: { reviewStatus?: unknown; titleAr?: unknown; titleEn?: unknown; description?: unknown };
  try {
    body = (await request.json()) as {
      reviewStatus?: unknown;
      titleAr?: unknown;
      titleEn?: unknown;
      description?: unknown;
    };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (body.reviewStatus !== undefined) {
    return NextResponse.json(
      { error: 'Use the /decision endpoint with a review rationale to change collection status.' },
      { status: 400 }
    );
  }

  const sets: string[] = [];
  const params: unknown[] = [];

  if (body.reviewStatus !== undefined) {
    const status = String(body.reviewStatus).trim();
    if (!isValidReviewTransitionStatus(status)) {
      return NextResponse.json({ error: 'Unsupported review status.' }, { status: 400 });
    }
    params.push(status);
    sets.push(`review_status = $${params.length}`);
  }
  if (typeof body.titleAr === 'string' && body.titleAr.trim()) {
    params.push(body.titleAr.trim().slice(0, 160));
    sets.push(`title_ar = $${params.length}`);
  }
  if (typeof body.titleEn === 'string') {
    params.push(body.titleEn.trim().slice(0, 160) || null);
    sets.push(`title_en = $${params.length}`);
  }
  if (typeof body.description === 'string') {
    params.push(body.description.trim().slice(0, 500) || null);
    sets.push(`description = $${params.length}`);
  }

  if (sets.length === 0) {
    return NextResponse.json({ error: 'No fields provided to update.' }, { status: 400 });
  }

  params.push(new Date().toISOString());
  sets.push(`updated_at = $${params.length}`);
  params.push(id);

  try {
    const db = getDb();
    if (body.reviewStatus !== undefined) {
      const nextStatus = String(body.reviewStatus).trim();
      const current = await db.query<{ parent_collection_id: string | null }>(
        'SELECT parent_collection_id FROM qke_pattern_collections WHERE id=$1', [id]
      );
      if (current.rowCount === 0) {
        return NextResponse.json({ error: 'Collection not found.' }, { status: 404 });
      }
      const parentId = current.rows[0].parent_collection_id;
      if (['approved', 'published'].includes(nextStatus) && parentId) {
        const parent = await db.query<{ review_status: string }>(
          'SELECT review_status FROM qke_pattern_collections WHERE id=$1', [parentId]
        );
        if (!parent.rowCount || !['approved', 'published'].includes(parent.rows[0].review_status)) {
          return NextResponse.json(
            { error: 'Approve or publish the parent pattern group before publishing this subgroup.' },
            { status: 409 }
          );
        }
      }
      if (!['approved', 'published'].includes(nextStatus)) {
        const publishedChildren = await db.query(
          `SELECT id FROM qke_pattern_collections
           WHERE parent_collection_id=$1 AND review_status IN ('approved','published') LIMIT 1`,
          [id]
        );
        if (publishedChildren.rowCount > 0) {
          return NextResponse.json(
            { error: 'Move or unpublish the approved child groups before changing this parent status.' },
            { status: 409 }
          );
        }
      }
    }
    const res = await db.query(
      `UPDATE qke_pattern_collections SET ${sets.join(', ')} WHERE id = ${params.length}`,
      params
    );
    if (res.rowCount === 0) {
      return NextResponse.json({ error: 'Collection not found.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not update collection.' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireManager(request);
  if ('error' in auth) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid collection id.' }, { status: 400 });

  try {
    const db = getDb();
    const history = await db.query(
      'SELECT id FROM qke_pattern_collection_review_events WHERE collection_id=$1 LIMIT 1', [id]
    );
    if (history.rowCount > 0) {
      return NextResponse.json(
        { error: 'This collection has an immutable review history. Retire it instead of deleting it.' },
        { status: 409 }
      );
    }
    const children = await db.query(
      'SELECT id FROM qke_pattern_collections WHERE parent_collection_id=$1 LIMIT 1', [id]
    );
    if (children.rowCount > 0) {
      return NextResponse.json(
        { error: 'Delete or reassign child pattern groups before deleting this parent.' },
        { status: 409 }
      );
    }
    const res = await db.query('DELETE FROM qke_pattern_collections WHERE id = $1', [id]);
    if (res.rowCount === 0) {
      return NextResponse.json({ error: 'Collection not found.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not delete collection.' }, { status: 500 });
  }
}
