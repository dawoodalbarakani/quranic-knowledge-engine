import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

export async function GET(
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

  try {
    const db = getDb();
    const result = await db.query<{
      id: string;
      dataset_id: string;
      previous_status: string | null;
      new_status: string;
      commercial_use_allowed: unknown;
      redistribution_allowed: unknown;
      terms_url: string;
      terms_snapshot: string;
      reviewer_user_id: string | null;
      reviewer_label: string;
      rationale: string;
      created_at: string;
    }>(
      `SELECT id, dataset_id, previous_status, new_status, commercial_use_allowed, redistribution_allowed,
              terms_url, terms_snapshot, reviewer_user_id, reviewer_label, rationale, created_at
       FROM qke_morphology_license_events
       WHERE dataset_id = $1
       ORDER BY created_at DESC, id DESC`,
      [datasetId]
    );
    const events = result.rows.map((row) => ({
      ...row,
      commercial_use_allowed: row.commercial_use_allowed === null ? null : toBool(row.commercial_use_allowed),
      redistribution_allowed: row.redistribution_allowed === null ? null : toBool(row.redistribution_allowed)
    }));
    return NextResponse.json({ datasetId, events }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load license audit trail.' }, { status: 500 });
  }
}
