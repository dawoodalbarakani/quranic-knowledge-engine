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
    const [collectionRes, versesRes] = await Promise.all([
      db.query(
        `SELECT id, slug, title_ar, title_en, description, collection_kind,
                matching_strategy, pattern_original, pattern_normalized,
                token_count, generation_method, review_status
         FROM qke_pattern_collections
         WHERE id = $1 AND review_status IN ('approved', 'published')`,
        [id]
      ),
      db.query(
        `SELECT cv.surah_number, cv.ayah_number, cv.match_excerpt, d.text_original
         FROM qke_pattern_collection_verses cv
         JOIN qke_search_verse_documents d
           ON d.import_batch_id = cv.import_batch_id AND d.source_record_key = cv.source_record_key
         WHERE cv.collection_id = $1
           AND EXISTS (
             SELECT 1 FROM qke_pattern_collections pc
             WHERE pc.id = cv.collection_id AND pc.review_status IN ('approved', 'published')
           )
         ORDER BY cv.position`,
        [id]
      )
    ]);

    if (collectionRes.rowCount === 0) {
      return NextResponse.json({ error: 'Collection not found.' }, { status: 404 });
    }

    return NextResponse.json(
      { collection: collectionRes.rows[0], verses: versesRes.rows },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load collection verses.' }, { status: 500 });
  }
}
