import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { isValidCollectionKind } from '@/lib/qke-patterns';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind')?.trim() ?? '';
  const q = url.searchParams.get('q')?.trim() ?? '';

  const params: unknown[] = [];
  const clauses: string[] = ["pc.review_status IN ('approved', 'published')"];

  if (kind && kind !== 'all') {
    if (!isValidCollectionKind(kind)) {
      return NextResponse.json({ error: 'Unsupported collection kind.' }, { status: 400 });
    }
    params.push(kind);
    clauses.push(`pc.collection_kind = $${params.length}`);
  }

  try {
    const db = getDb();
    if (q) {
      const escaped = q.replace(/[\\%_]/gu, '\\$&');
      params.push(`%${escaped}%`);
      const p = `$${params.length}`;
      const op = db.driver === 'postgres' ? 'ILIKE' : 'LIKE';
      clauses.push(
        db.driver === 'postgres'
          ? `(pc.title_ar ${op} ${p} ESCAPE '\\' OR COALESCE(pc.title_en, '') ${op} ${p} ESCAPE '\\' OR pc.pattern_original ${op} ${p} ESCAPE '\\' OR COALESCE(pc.pattern_normalized, '') ${op} ${p} ESCAPE '\\')`
          : `(LOWER(pc.title_ar) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(COALESCE(pc.title_en, '')) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(pc.pattern_original) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(COALESCE(pc.pattern_normalized, '')) LIKE LOWER(${p}) ESCAPE '\\')`
      );
    }

    const result = await db.query(
      `WITH verse_links AS (
         SELECT collection_id FROM qke_pattern_collection_verses
         UNION ALL SELECT collection_id FROM qke_pattern_collection_qul_verses
       ), verse_counts AS (
         SELECT collection_id,COUNT(*) AS verse_count FROM verse_links GROUP BY collection_id
       ), child_counts AS (
         SELECT parent_collection_id,COUNT(*) AS children_count
         FROM qke_pattern_collections WHERE parent_collection_id IS NOT NULL AND review_status IN ('approved','published') GROUP BY parent_collection_id
       )
       SELECT pc.id,pc.slug,pc.title_ar,pc.title_en,pc.description,
              pc.collection_kind,pc.matching_strategy,pc.pattern_original,
              pc.pattern_normalized,pc.token_count,pc.generation_method,
              pc.review_status,pc.parent_collection_id,
              COALESCE(vc.verse_count,0) AS verse_count,
              COALESCE(cc.children_count,0) AS children_count
       FROM qke_pattern_collections pc
       LEFT JOIN verse_counts vc ON vc.collection_id=pc.id
       LEFT JOIN child_counts cc ON cc.parent_collection_id=pc.id
       WHERE ${clauses.join(' AND ')}
       GROUP BY pc.id,vc.verse_count,cc.children_count
       ORDER BY pc.parent_collection_id NULLS FIRST,verse_count DESC,pc.title_ar`,
      params
    );

    const collections = result.rows.map((row) => ({
      ...row,
      verse_count: Number((row as { verse_count?: number | string }).verse_count ?? 0),
      children_count: Number((row as { children_count?: number | string }).children_count ?? 0)
    }));

    return NextResponse.json({ collections }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load collections.' }, { status: 500 });
  }
}
