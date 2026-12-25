import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import { isDatasetKey, isSha256Hex, parseHttpsUrl } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

export async function GET(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.morphology.license.review')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  try {
    const db = getDb();
    const result = await db.query<{
      id: string;
      source_title: string;
      dataset_key: string;
      dataset_version: string;
      license_status: string;
      commercial_use_allowed: unknown;
      redistribution_allowed: unknown;
      license_reviewed_at: string | null;
      license_reviewed_by: string | null;
      license_review_rationale: string | null;
      terms_url: string | null;
      terms_snapshot: string | null;
      file_sha256: string | null;
      created_at: string;
    }>(
      `SELECT ds.id,
              src.title AS source_title,
              ds.dataset_key,
              ds.dataset_version,
              ds.license_status,
              ds.commercial_use_allowed,
              ds.redistribution_allowed,
              ds.license_reviewed_at,
              ds.license_reviewed_by,
              ds.license_review_rationale,
              ds.terms_url,
              ds.terms_snapshot,
              ds.file_sha256,
              ds.created_at
       FROM qke_morphology_source_datasets ds
       JOIN sources src ON src.id = ds.source_id
       ORDER BY CASE ds.license_status WHEN 'pending' THEN 0 WHEN 'restricted' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END,
                ds.created_at DESC`
    );

    const datasets = result.rows.map((row) => ({
      ...row,
      commercial_use_allowed: row.commercial_use_allowed === null ? null : toBool(row.commercial_use_allowed),
      redistribution_allowed: row.redistribution_allowed === null ? null : toBool(row.redistribution_allowed)
    }));

    return NextResponse.json({ datasets }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load morphology datasets.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.morphology.license.review')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const sourceTitle = typeof body.sourceTitle === 'string' ? body.sourceTitle.trim() : '';
  const datasetKey = typeof body.datasetKey === 'string' ? body.datasetKey.trim() : '';
  const datasetVersion = typeof body.datasetVersion === 'string' ? body.datasetVersion.trim() : '';
  const rawTermsUrl = typeof body.termsUrl === 'string' ? body.termsUrl.trim() : '';
  const rawSha = typeof body.fileSha256 === 'string' ? body.fileSha256.trim().toLowerCase() : '';

  if (sourceTitle.length < 3 || sourceTitle.length > 200) {
    return NextResponse.json({ error: 'Source title must contain 3..200 characters.' }, { status: 400 });
  }
  if (!isDatasetKey(datasetKey)) {
    return NextResponse.json({ error: 'Dataset key must be 2..120 characters (letters, digits, ., _, -).' }, { status: 400 });
  }
  if (datasetVersion.length < 1 || datasetVersion.length > 64) {
    return NextResponse.json({ error: 'Dataset version must contain 1..64 characters.' }, { status: 400 });
  }

  let parsedTermsUrl: string | null = null;
  if (rawTermsUrl) {
    const parsed = parseHttpsUrl(rawTermsUrl);
    if (!parsed) {
      return NextResponse.json({ error: 'Terms URL must be a valid https:// URL.' }, { status: 400 });
    }
    parsedTermsUrl = parsed.toString();
  }

  let fileSha256: string | null = null;
  if (rawSha) {
    if (!isSha256Hex(rawSha)) {
      return NextResponse.json({ error: 'File SHA-256 must be a 64-character hexadecimal string.' }, { status: 400 });
    }
    fileSha256 = rawSha;
  }

  try {
    const db = getDb();
    const outcome = await db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM qke_morphology_source_datasets WHERE dataset_key = $1',
        [datasetKey]
      );
      if (existing.rowCount > 0) {
        return { status: 409 as const, payload: { error: 'A dataset with this key already exists.' } };
      }
      const nowIso = new Date().toISOString();
      const sourceId = newUuid();
      const datasetId = newUuid();
      await client.query(
        `INSERT INTO sources (id, title, source_url, license_url, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [sourceId, sourceTitle, parsedTermsUrl, parsedTermsUrl, nowIso]
      );
      await client.query(
        `INSERT INTO qke_morphology_source_datasets
           (id, source_id, dataset_key, dataset_version, license_status, commercial_use_allowed, redistribution_allowed, terms_url, file_sha256, metadata, created_at)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10)`,
        [datasetId, sourceId, datasetKey, datasetVersion, false, false, parsedTermsUrl, fileSha256, '{}', nowIso]
      );
      return {
        status: 201 as const,
        payload: {
          dataset: {
            id: datasetId,
            source_title: sourceTitle,
            dataset_key: datasetKey,
            dataset_version: datasetVersion,
            license_status: 'pending',
            commercial_use_allowed: false,
            redistribution_allowed: false,
            license_reviewed_at: null,
            license_reviewed_by: null,
            license_review_rationale: null,
            terms_url: parsedTermsUrl,
            terms_snapshot: null,
            file_sha256: fileSha256,
            created_at: nowIso
          }
        }
      };
    });
    return NextResponse.json(outcome.payload, { status: outcome.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not register candidate dataset.' }, { status: 500 });
  }
}
