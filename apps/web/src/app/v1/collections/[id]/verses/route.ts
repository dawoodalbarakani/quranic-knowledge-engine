import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid collection id.' }, { status: 400 });
  try {
    const db = getDb();
    const result = await db.query(
      `SELECT cv.surah_number, cv.ayah_number, cv.match_excerpt, d.text_original
       FROM qke_pattern_collection_verses cv
       JOIN qke_search_verse_documents d
         ON d.import_batch_id = cv.import_batch_id AND d.source_record_key = cv.source_record_key
       WHERE cv.collection_id = $1
         AND EXISTS (SELECT 1 FROM qke_pattern_collections pc WHERE pc.id = cv.collection_id AND pc.review_status IN ('approved', 'published'))
       ORDER BY cv.position`,
      [id]
    );
    return NextResponse.json({ verses: result.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load collection verses.' }, { status: 500 });
  }
}
