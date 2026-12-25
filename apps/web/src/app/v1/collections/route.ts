import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    const result = await db.query(
      `SELECT id, slug, title_ar, title_en, description, collection_kind, matching_strategy, pattern_original, review_status
       FROM qke_pattern_collections
       WHERE review_status IN ('approved', 'published')
       ORDER BY title_ar`
    );
    return NextResponse.json({ collections: result.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load collections.' }, { status: 500 });
  }
}
