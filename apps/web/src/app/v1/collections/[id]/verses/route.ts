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
        `SELECT pc.id,pc.slug,pc.title_ar,pc.title_en,pc.description,pc.collection_kind,
                pc.matching_strategy,pc.pattern_original,pc.pattern_normalized,
                pc.token_count,pc.generation_method,pc.review_status,pc.parent_collection_id,
                parent.title_ar AS parent_title_ar
         FROM qke_pattern_collections pc
         LEFT JOIN qke_pattern_collections parent ON parent.id=pc.parent_collection_id
         WHERE pc.id=$1 AND pc.review_status IN ('approved','published')`,
        [id]
      ),
      db.query(
        `SELECT v.surah_number,v.ayah_number,v.match_excerpt,v.text_original
         FROM (
           SELECT cv.surah_number,cv.ayah_number,cv.match_excerpt,d.text_original,cv.position
           FROM qke_pattern_collection_verses cv
           JOIN qke_search_verse_documents d
             ON d.import_batch_id=cv.import_batch_id AND d.source_record_key=cv.source_record_key
           WHERE cv.collection_id=$1
           UNION ALL
           SELECT qv.surah_number,qv.ayah_number,qv.match_excerpt,qv.match_excerpt AS text_original,qv.position
           FROM qke_pattern_collection_qul_verses qv WHERE qv.collection_id=$1
         ) v ORDER BY v.position`,
        [id]
      )
    ]);

    const childrenRes = await db.query(
      `SELECT id,title_ar,title_en,pattern_original,token_count
       FROM qke_pattern_collections
       WHERE parent_collection_id=$1 AND review_status IN ('approved','published')
       ORDER BY token_count,title_ar`, [id]
    );
    if (collectionRes.rowCount === 0) {
      return NextResponse.json({ error: 'Collection not found.' }, { status: 404 });
    }

    return NextResponse.json(
      { collection: collectionRes.rows[0], children: childrenRes.rows, verses: versesRes.rows },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load collection verses.' }, { status: 500 });
  }
}
