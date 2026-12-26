import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { qulSurahIndexSql, qulSurahMetadataSql } from '@/lib/qke-qul';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    const [metadata, counts] = await Promise.all([
      db.query<{
        number: number | string;
        name_ar: string;
        name_en: string;
        revelation: string;
        ayah_count: number | string;
      }>(qulSurahMetadataSql().text),
      db.query<{ surah_number: number | string; indexed_ayahs: number | string }>(qulSurahIndexSql().text)
    ]);
    const byNum = new Map<number, number>();
    for (const row of counts.rows) byNum.set(Number(row.surah_number), Number(row.indexed_ayahs));
    const surahs = metadata.rows.map((row) => ({
      number: Number(row.number),
      nameAr: row.name_ar,
      nameEn: row.name_en,
      revelation: row.revelation === 'makkah' ? 'makkah' : 'madinah',
      ayahCount: Number(row.ayah_count),
      indexedAyahs: byNum.get(Number(row.number)) ?? 0
    }));
    const totalIndexed = surahs.reduce((acc, s) => acc + s.indexedAyahs, 0);
    return NextResponse.json({ surahs, totalIndexed }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load surah index.' }, { status: 500 });
  }
}
