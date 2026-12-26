import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { qulSurahWordsSql } from '@/lib/qke-qul';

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
    const sql = qulSurahWordsSql(surah, ayah);
    const result = await db.query(sql.text, sql.values);
    return NextResponse.json({ surah, ayah, words: result.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load verse words.' }, { status: 500 });
  }
}
