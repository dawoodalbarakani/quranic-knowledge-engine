import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import { isUuid, parseHttpsUrl } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

const ALLOWED_DECISIONS = new Set(['approved', 'restricted', 'rejected']);

export async function POST(
  request: Request,
  context: { params: Promise<{ datasetId: string }> }
) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.morphology.license.review')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  const { datasetId } = await context.params;
  if (!isUuid(datasetId)) {
    return NextResponse.json({ error: 'Invalid dataset id.' }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const decision = typeof body.decision === 'string' ? body.decision : '';
  if (!ALLOWED_DECISIONS.has(decision)) {
    return NextResponse.json({ error: 'Decision must be approved, restricted, or rejected.' }, { status: 400 });
  }
  if (typeof body.commercialUseAllowed !== 'boolean' || typeof body.redistributionAllowed !== 'boolean') {
    return NextResponse.json(
      { error: 'Explicit boolean values for commercialUseAllowed and redistributionAllowed are required.' },
      { status: 400 }
    );
  }
  const parsedUrl = parseHttpsUrl(body.termsUrl);
  if (!parsedUrl) {
    return NextResponse.json({ error: 'Official terms URL must be a valid https:// URL.' }, { status: 400 });
  }
  const termsSnapshot = typeof body.termsSnapshot === 'string' ? body.termsSnapshot.trim() : '';
  if (termsSnapshot.length < 20 || termsSnapshot.length > 20000) {
    return NextResponse.json({ error: 'Terms evidence snapshot must contain 20..20000 characters.' }, { status: 400 });
  }
  const rationale = typeof body.rationale === 'string' ? body.rationale.trim() : '';
  if (rationale.length < 10 || rationale.length > 4000) {
    return NextResponse.json({ error: 'Decision rationale must contain 10..4000 characters.' }, { status: 400 });
  }
  if (decision === 'approved' && (!body.commercialUseAllowed || !body.redistributionAllowed)) {
    return NextResponse.json(
      { error: 'Approval requires explicit commercial-use and redistribution rights.' },
      { status: 400 }
    );
  }

  const termsUrl = parsedUrl.toString();
  const commercialUseAllowed = body.commercialUseAllowed;
  const redistributionAllowed = body.redistributionAllowed;

  try {
    const db = getDb();
    const outcome = await db.withTransaction(async (client) => {
      const found = await client.query<{ id: string; license_status: string }>(
        'SELECT id, license_status FROM qke_morphology_source_datasets WHERE id = $1',
        [datasetId]
      );
      const row = found.rows[0];
      if (!row) {
        return { status: 404 as const, payload: { error: 'Dataset not found.' } };
      }

      const nowIso = new Date().toISOString();
      await client.query(
        `UPDATE qke_morphology_source_datasets
         SET license_status = $1,
             commercial_use_allowed = $2,
             redistribution_allowed = $3,
             license_reviewed_at = $4,
             license_reviewed_by = $5,
             license_reviewed_by_user_id = $6,
             license_review_rationale = $7,
             terms_url = $8,
             terms_snapshot = $9
         WHERE id = $10`,
        [
          decision,
          commercialUseAllowed,
          redistributionAllowed,
          nowIso,
          reviewer.displayName,
          reviewer.id,
          rationale,
          termsUrl,
          termsSnapshot,
          datasetId
        ]
      );

      const eventId = newUuid();
      await client.query(
        `INSERT INTO qke_morphology_license_events
           (id, dataset_id, previous_status, new_status, commercial_use_allowed, redistribution_allowed, terms_url, terms_snapshot, reviewer_user_id, reviewer_label, rationale, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          eventId,
          datasetId,
          row.license_status,
          decision,
          commercialUseAllowed,
          redistributionAllowed,
          termsUrl,
          termsSnapshot,
          reviewer.id,
          reviewer.displayName,
          rationale,
          nowIso
        ]
      );

      return {
        status: 200 as const,
        payload: {
          dataset: {
            id: datasetId,
            license_status: decision,
            commercial_use_allowed: commercialUseAllowed,
            redistribution_allowed: redistributionAllowed,
            license_reviewed_at: nowIso,
            license_reviewed_by: reviewer.displayName,
            license_review_rationale: rationale,
            terms_url: termsUrl,
            terms_snapshot: termsSnapshot
          },
          eventId
        }
      };
    });

    return NextResponse.json(outcome.payload, { status: outcome.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not record license decision.' }, { status: 500 });
  }
}
