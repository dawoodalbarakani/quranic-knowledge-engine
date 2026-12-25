import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { getSurahMeta } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ surah: string }> }
) {
  const { surah: raw } = await context.params;
  const surahNumber = Number(raw);
  const meta = getSurahMeta(surahNumber);
  if (!meta) {
    return NextResponse.json({ error: 'Surah number must be an integer between 1 and 114.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const [versesRes, wordsRes] = await Promise.all([
      db.query<{
        source_record_key: string;
        surah_number: number | string;
        ayah_number: number | string;
        text_original: string;
      }>(
        `SELECT source_record_key, surah_number, ayah_number, text_original
         FROM qke_search_verse_documents
         WHERE import_batch_id = (SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1)
           AND surah_number = $1
         ORDER BY ayah_number`,
        [surahNumber]
      ),
      db.query<{
        source_record_key: string;
        ayah_number: number | string;
        word_position: number | string;
        text_original: string;
        word_occurrence_id: string | null;
      }>(
        `SELECT d.source_record_key, d.ayah_number, d.word_position, d.text_original, wo.id AS word_occurrence_id
         FROM qke_search_word_documents d
         LEFT JOIN quran_word_occurrences wo
           ON wo.import_batch_id = d.import_batch_id AND wo.source_record_key = d.source_record_key
         WHERE d.import_batch_id = (SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1)
           AND d.surah_number = $1
         ORDER BY d.ayah_number, d.word_position`,
        [surahNumber]
      )
    ]);

    const wordsByAyah = new Map<number, Array<{
      sourceRecordKey: string;
      position: number;
      text: string;
      occurrenceId: string | null;
    }>>();

    for (const row of wordsRes.rows) {
      const ayah = Number(row.ayah_number);
      let list = wordsByAyah.get(ayah);
      if (!list) {
        list = [];
        wordsByAyah.set(ayah, list);
      }
      list.push({
        sourceRecordKey: row.source_record_key,
        position: Number(row.word_position),
        text: row.text_original,
        occurrenceId: row.word_occurrence_id
      });
    }

    const verses = versesRes.rows.map((v) => {
      const ayah = Number(v.ayah_number);
      return {
        sourceRecordKey: v.source_record_key,
        surah: Number(v.surah_number),
        ayah,
        text: v.text_original,
        words: wordsByAyah.get(ayah) ?? []
      };
    });

    return NextResponse.json(
      { surah: meta, verses },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load surah verses.' }, { status: 500 });
  }
}
