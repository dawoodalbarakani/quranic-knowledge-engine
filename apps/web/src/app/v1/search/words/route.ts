import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { normalizeArabicText } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

const MODES = new Set(['exact', 'phrase', 'contains', 'word']);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = (url.searchParams.get('q') ?? '').trim();
  if (!query) return NextResponse.json({ error: 'Query parameter q is required.' }, { status: 400 });
  const mode = url.searchParams.get('mode') ?? 'contains';
  if (!MODES.has(mode)) return NextResponse.json({ error: `Unsupported search mode: ${mode}` }, { status: 400 });
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '25', 10) || 25));
  const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0);
  const normalize = url.searchParams.get('normalize') === 'true';
  const surahRaw = url.searchParams.get('surah');
  const fromRaw = url.searchParams.get('fromAyah');
  const toRaw = url.searchParams.get('toAyah');
  const surah = surahRaw ? Number.parseInt(surahRaw, 10) : null;
  const fromAyah = fromRaw ? Number.parseInt(fromRaw, 10) : null;
  const toAyah = toRaw ? Number.parseInt(toRaw, 10) : null;
  if (surah !== null && (!Number.isInteger(surah) || surah < 1 || surah > 114)) {
    return NextResponse.json({ error: 'surah must be between 1 and 114.' }, { status: 400 });
  }
  if (fromAyah !== null && (!Number.isInteger(fromAyah) || fromAyah < 1)) {
    return NextResponse.json({ error: 'fromAyah must be a positive integer.' }, { status: 400 });
  }
  if (toAyah !== null && (!Number.isInteger(toAyah) || toAyah < 1)) {
    return NextResponse.json({ error: 'toAyah must be a positive integer.' }, { status: 400 });
  }
  if (fromAyah !== null && toAyah !== null && toAyah < fromAyah) {
    return NextResponse.json({ error: 'toAyah must not be less than fromAyah.' }, { status: 400 });
  }

  const db = getDb();
  const column = normalize ? 'normalized_text' : 'text_original';
  const searchQuery = normalize ? normalizeArabicText(query) : query;
  const params: unknown[] = [];
  const clauses: string[] = [];

  if (mode === 'exact' || mode === 'word') {
    params.push(searchQuery);
    clauses.push(`d.${column} = $${params.length}`);
  } else {
    const escaped = searchQuery.replace(/[\\%_]/gu, '\\$&');
    params.push(`%${escaped}%`);
    clauses.push(db.driver === 'postgres' ? `d.${column} ILIKE $${params.length} ESCAPE '\\'` : `LOWER(d.${column}) LIKE LOWER($${params.length}) ESCAPE '\\'`);
  }
  if (surah !== null) {
    params.push(surah);
    clauses.push(`d.surah_number = $${params.length}`);
  }
  if (fromAyah !== null) {
    params.push(fromAyah);
    clauses.push(`d.ayah_number >= $${params.length}`);
  }
  if (toAyah !== null) {
    params.push(toAyah);
    clauses.push(`d.ayah_number <= $${params.length}`);
  }

  const whereSql = clauses.join(' AND ');
  const countSql = `SELECT COUNT(*) AS total FROM qke_search_word_documents d WHERE ${whereSql}`;
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;

  try {
    const sql = `SELECT d.source_record_key, d.surah_number, d.ayah_number, d.word_position, d.text_original,
                        wo.id AS word_occurrence_id
                 FROM qke_search_word_documents d
                 LEFT JOIN quran_word_occurrences wo
                   ON wo.import_batch_id = d.import_batch_id AND wo.source_record_key = d.source_record_key
                 WHERE ${whereSql}
                 ORDER BY d.surah_number, d.ayah_number, d.word_position
                 LIMIT $${limitIdx} OFFSET $${offsetIdx}`;
    const [countRes, result] = await Promise.all([
      db.query<{ total: number | string }>(countSql, params),
      db.query(sql, [...params, limit, offset])
    ]);
    const total = Number(countRes.rows[0]?.total ?? 0);
    return NextResponse.json(
      { query, mode, normalized: normalize, pagination: { limit, offset, total }, results: result.rows },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Word search query failed.' }, { status: 500 });
  }
}
