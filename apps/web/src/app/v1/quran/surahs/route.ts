import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { SURAH_META } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    const counts = await db.query<{ surah_number: number | string; indexed_ayahs: number | string }>(
      `SELECT surah_number, COUNT(*) AS indexed_ayahs
       FROM qke_search_verse_documents
       WHERE import_batch_id = (SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1)
       GROUP BY surah_number`
    );
    const byNum = new Map<number, number>();
    for (const row of counts.rows) {
      byNum.set(Number(row.surah_number), Number(row.indexed_ayahs));
    }
    const surahs = SURAH_META.map((s) => ({
      ...s,
      indexedAyahs: byNum.get(s.number) ?? 0
    }));
    const totalIndexed = surahs.reduce((acc, s) => acc + s.indexedAyahs, 0);
    return NextResponse.json(
      { surahs, totalIndexed },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load surah index.' }, { status: 500 });
  }
}
