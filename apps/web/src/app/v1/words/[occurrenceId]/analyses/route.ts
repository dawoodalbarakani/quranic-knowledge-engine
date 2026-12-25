import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ occurrenceId: string }> }
) {
  const { occurrenceId } = await context.params;
  if (!isUuid(occurrenceId)) return NextResponse.json({ error: 'Invalid word occurrence id.' }, { status: 400 });
  try {
    const db = getDb();
    const result = await db.query<{
      analysis_id: string;
      features: unknown;
      source_claim_id: string | null;
      [key: string]: unknown;
    }>(
      `SELECT wa.id AS analysis_id, wa.part_of_speech, wa.features, wa.review_status, wa.source_claim_id,
              wa.source_dataset_id, wa.source_record_key, wa.source_analysis_key, wa.source_version,
              wa.confidence, wa.analysis_payload_sha256, wa.reviewed_at, wa.reviewed_by, wa.review_rationale,
              r.id AS root_id, r.root_text, l.id AS lemma_id, l.lemma_text,
              ds.dataset_key, ds.dataset_version, ds.license_status, src.title AS source_title
       FROM word_analyses wa
       LEFT JOIN roots r ON r.id = wa.root_id
       LEFT JOIN lemmas l ON l.id = wa.lemma_id
       LEFT JOIN qke_morphology_source_datasets ds ON ds.id = wa.source_dataset_id
       LEFT JOIN sources src ON src.id = ds.source_id
       WHERE wa.word_occurrence_id = $1
       ORDER BY CASE wa.review_status WHEN 'reviewed' THEN 0 WHEN 'suggested' THEN 1 ELSE 2 END, wa.id`,
      [occurrenceId]
    );
    const analyses = result.rows.map((row) => {
      let features = row.features;
      if (typeof features === 'string') {
        try { features = JSON.parse(features); } catch { features = null; }
      }
      return { ...row, features };
    });
    return NextResponse.json({ wordOccurrenceId: occurrenceId, analyses }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load word analyses.' }, { status: 500 });
  }
}
