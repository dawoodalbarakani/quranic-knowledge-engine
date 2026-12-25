import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ surah: string; ayah: string }> }
) {
  const { surah: rawSurah, ayah: rawAyah } = await context.params;
  const surah = Number(rawSurah);
  const ayah = Number(rawAyah);
  if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
    return NextResponse.json({ error: 'Invalid surah or ayah coordinates.' }, { status: 400 });
  }
  try {
    const db = getDb();
    const result = await db.query(
      `SELECT d.source_record_key, d.word_position, d.text_original, wo.id AS word_occurrence_id, wo.canonical_occurrence_key
       FROM qke_search_word_documents d
       LEFT JOIN quran_word_occurrences wo
         ON wo.import_batch_id = d.import_batch_id AND wo.source_record_key = d.source_record_key
       WHERE d.import_batch_id = (SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1)
         AND d.surah_number = $1 AND d.ayah_number = $2
       ORDER BY d.word_position`,
      [surah, ayah]
    );
    return NextResponse.json({ surah, ayah, words: result.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load verse words.' }, { status: 500 });
  }
}
