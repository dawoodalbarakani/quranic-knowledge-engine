import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ rootId: string }> }
) {
  const { rootId } = await context.params;
  if (!isUuid(rootId)) return NextResponse.json({ error: 'Invalid root id.' }, { status: 400 });
  try {
    const db = getDb();
    const result = await db.query<{ root_text: string; features: unknown; [key: string]: unknown }>(
      `SELECT r.id AS root_id, r.root_text, wa.id AS analysis_id, wa.word_occurrence_id,
              wo.canonical_occurrence_key, wo.source_text AS word_text, wo.position AS word_position,
              v.surah_number, v.ayah_number, wa.part_of_speech, wa.features,
              wa.source_claim_id, wa.source_dataset_id, wa.source_record_key, wa.source_version, wa.confidence
       FROM word_analyses wa
       JOIN roots r ON r.id = wa.root_id
       JOIN quran_word_occurrences wo ON wo.id = wa.word_occurrence_id
       JOIN quran_verses v ON v.id = wo.verse_id
       JOIN qke_morphology_source_datasets ds ON ds.id = wa.source_dataset_id
       WHERE wa.root_id = $1
         AND wa.review_status = 'reviewed'
         AND ds.license_status = 'approved'
       ORDER BY v.surah_number, v.ayah_number, wo.position, wa.id`,
      [rootId]
    );
    const occurrences = result.rows.map((row) => {
      let features = row.features;
      if (typeof features === 'string') {
        try { features = JSON.parse(features); } catch { features = null; }
      }
      return { ...row, features };
    });
    return NextResponse.json(
      { root: occurrences[0]?.root_text ?? null, total: occurrences.length, occurrences },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load root occurrences.' }, { status: 500 });
  }
}
