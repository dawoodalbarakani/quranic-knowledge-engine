import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ analysisId: string }> }
) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.morphology.review.decide')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  const { analysisId } = await context.params;
  if (!isUuid(analysisId)) {
    return NextResponse.json({ error: 'Invalid analysis id.' }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const decision = body.decision;
  const rationale = typeof body.rationale === 'string' ? body.rationale.trim() : '';
  if (decision !== 'reviewed' && decision !== 'rejected') {
    return NextResponse.json({ error: 'Decision must be "reviewed" or "rejected".' }, { status: 400 });
  }
  if (rationale.length < 10 || rationale.length > 4000) {
    return NextResponse.json({ error: 'Rationale must contain 10..4000 characters.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const outcome = await db.withTransaction(async (client) => {
      const found = await client.query<{
        id: string;
        review_status: string;
        source_claim_id: string | null;
        source_dataset_id: string | null;
        license_status: string | null;
      }>(
        `SELECT wa.id, wa.review_status, wa.source_claim_id, wa.source_dataset_id, ds.license_status
         FROM word_analyses wa
         LEFT JOIN qke_morphology_source_datasets ds ON ds.id = wa.source_dataset_id
         WHERE wa.id = $1`,
        [analysisId]
      );
      const row = found.rows[0];
      if (!row) {
        return { status: 404 as const, payload: { error: 'Morphology analysis not found.' } };
      }
      if (row.review_status !== 'unreviewed' && row.review_status !== 'suggested') {
        return {
          status: 409 as const,
          payload: { error: `Analysis in status "${row.review_status}" cannot be decided again.` }
        };
      }

      if (decision === 'reviewed') {
        if (!row.source_claim_id) {
          return {
            status: 400 as const,
            payload: { error: 'Approval requires a linked source claim.' }
          };
        }
        if (!row.source_dataset_id || row.license_status !== 'approved') {
          return {
            status: 400 as const,
            payload: { error: 'Approval requires an approved morphology dataset license.' }
          };
        }
        const citationCount = await client.query<{ total: number | string }>(
          'SELECT COUNT(*) AS total FROM claim_sources WHERE claim_id = $1',
          [row.source_claim_id]
        );
        if (Number(citationCount.rows[0]?.total ?? 0) === 0) {
          return {
            status: 400 as const,
            payload: { error: 'Approval requires at least one source citation.' }
          };
        }
      }

      const nowIso = new Date().toISOString();
      await client.query(
        `UPDATE word_analyses
         SET review_status = $1, reviewed_at = $2, reviewed_by = $3, review_rationale = $4
         WHERE id = $5`,
        [decision, nowIso, reviewer.displayName, rationale, analysisId]
      );
      const eventId = newUuid();
      await client.query(
        `INSERT INTO qke_morphology_review_events
           (id, analysis_id, previous_status, new_status, reviewer_user_id, reviewer_label, rationale, source_reference_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [eventId, analysisId, row.review_status, decision, reviewer.id, reviewer.displayName, rationale, null, nowIso]
      );

      return {
        status: 200 as const,
        payload: {
          analysis: {
            id: analysisId,
            review_status: decision,
            reviewed_at: nowIso,
            reviewed_by: reviewer.displayName,
            review_rationale: rationale
          },
          eventId
        }
      };
    });

    return NextResponse.json(outcome.payload, { status: outcome.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not record review decision.' }, { status: 500 });
  }
}
