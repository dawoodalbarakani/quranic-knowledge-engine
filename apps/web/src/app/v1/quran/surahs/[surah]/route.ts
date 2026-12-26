import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { qulSurahMetadataSql, qulSurahVersesSql, qulSurahWordsSql } from '@/lib/qke-qul';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ surah: string }> }
) {
  const { surah: raw } = await context.params;
  const surahNumber = Number(raw);
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
    return NextResponse.json({ error: 'Surah number must be an integer between 1 and 114.' }, { status: 400 });
  }

  try {
    const db = getDb();
    const [metaRes, versesRes, wordsRes] = await Promise.all([
      db.query<{
        number: number | string; name_ar: string; name_en: string;
        revelation: string; ayah_count: number | string;
      }>(qulSurahMetadataSql(surahNumber).text, [String(surahNumber)]),
      db.query<{
        source_record_key: string; surah_number: number | string;
        ayah_number: number | string; text_original: string;
      }>(qulSurahVersesSql(surahNumber).text, [surahNumber]),
      db.query<{
        source_record_key: string; ayah_number: number | string;
        word_position: number | string; text_original: string;
        word_occurrence_id: string | null;
      }>(qulSurahWordsSql(surahNumber).text, [surahNumber])
    ]);
    const metaRow = metaRes.rows[0];
    if (!metaRow) return NextResponse.json({ error: 'Surah metadata was not found.' }, { status: 404 });
    const meta = {
      number: Number(metaRow.number),
      nameAr: metaRow.name_ar,
      nameEn: metaRow.name_en,
      revelation: metaRow.revelation === 'makkah' ? 'makkah' : 'madinah',
      ayahCount: Number(metaRow.ayah_count)
    };

    const wordsByAyah = new Map<number, Array<{
      sourceRecordKey: string; position: number; text: string; occurrenceId: string | null;
    }>>();
    for (const row of wordsRes.rows) {
      const ayah = Number(row.ayah_number);
      const list = wordsByAyah.get(ayah) ?? [];
      list.push({
        sourceRecordKey: row.source_record_key,
        position: Number(row.word_position),
        text: row.text_original,
        occurrenceId: row.word_occurrence_id
      });
      wordsByAyah.set(ayah, list);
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
    return NextResponse.json({ surah: meta, verses }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load surah verses.' }, { status: 500 });
  }
}
