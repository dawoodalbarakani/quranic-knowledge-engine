import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { normalizeArabicText } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

const MODES = new Set(['exact', 'phrase', 'contains', 'word']);

type VerseRow = {
  source_record_key: string;
  surah_number: number;
  ayah_number: number;
  text_original: string;
};

function parseSearchParams(url: URL) {
  const query = (url.searchParams.get('q') ?? '').trim();
  if (!query) throw new Error('Query parameter q is required.');
  const mode = url.searchParams.get('mode') ?? 'contains';
  if (!MODES.has(mode)) throw new Error(`Unsupported search mode: ${mode}`);
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '25', 10) || 25));
  const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0);
  const normalize = url.searchParams.get('normalize') === 'true';
  const surahRaw = url.searchParams.get('surah');
  const fromRaw = url.searchParams.get('fromAyah');
  const toRaw = url.searchParams.get('toAyah');
  const surah = surahRaw ? Number.parseInt(surahRaw, 10) : null;
  const fromAyah = fromRaw ? Number.parseInt(fromRaw, 10) : null;
  const toAyah = toRaw ? Number.parseInt(toRaw, 10) : null;
  if (surah !== null && (!Number.isInteger(surah) || surah < 1 || surah > 114)) throw new Error('surah must be between 1 and 114.');
  if (fromAyah !== null && (!Number.isInteger(fromAyah) || fromAyah < 1)) throw new Error('fromAyah must be a positive integer.');
  if (toAyah !== null && (!Number.isInteger(toAyah) || toAyah < 1)) throw new Error('toAyah must be a positive integer.');
  if (fromAyah !== null && toAyah !== null && toAyah < fromAyah) throw new Error('toAyah must not be less than fromAyah.');
  const searchQuery = normalize ? normalizeArabicText(query) : query;
  return { query, mode, limit, offset, normalize, searchQuery, surah, fromAyah, toAyah };
}

export async function GET(request: Request) {
  let req;
  try {
    req = parseSearchParams(new URL(request.url));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid search request.' }, { status: 400 });
  }
  const db = getDb();
  const column = req.normalize ? 'normalized_text' : 'text_original';
  const params: unknown[] = [];
  const clauses: string[] = [];

  if (req.mode === 'exact') {
    params.push(req.searchQuery);
    clauses.push(`${column} = $${params.length}`);
  } else {
    const escaped = req.searchQuery.replace(/[\\%_]/gu, '\\$&');
    params.push(`%${escaped}%`);
    clauses.push(db.driver === 'postgres' ? `${column} ILIKE $${params.length} ESCAPE '\\'` : `LOWER(${column}) LIKE LOWER($${params.length}) ESCAPE '\\'`);
  }

  if (req.surah !== null) {
    params.push(req.surah);
    clauses.push(`surah_number = $${params.length}`);
  }
  if (req.fromAyah !== null) {
    params.push(req.fromAyah);
    clauses.push(`ayah_number >= $${params.length}`);
  }
  if (req.toAyah !== null) {
    params.push(req.toAyah);
    clauses.push(`ayah_number <= $${params.length}`);
  }

  const whereSql = clauses.join(' AND ');

  try {
    let total: number;
    let results: VerseRow[];

    if (req.mode === 'word') {
      // Filter whole-word matches before pagination so total & offsets remain exact across SQLite and PostgreSQL
      const sql = `SELECT source_record_key, surah_number, ayah_number, text_original
                   FROM qke_search_verse_documents
                   WHERE ${whereSql}
                   ORDER BY surah_number, ayah_number`;
      const result = await db.query<VerseRow>(sql, params);
      const needle = req.searchQuery.toLowerCase();
      const matched = result.rows.filter((row) => {
        const hay = req.normalize ? normalizeArabicText(row.text_original) : row.text_original;
        return hay.toLowerCase().split(/\s+/).includes(needle);
      });
      total = matched.length;
      results = matched.slice(req.offset, req.offset + req.limit);
    } else {
      const countSql = `SELECT COUNT(*) AS total FROM qke_search_verse_documents WHERE ${whereSql}`;
      const limitIdx = params.length + 1;
      const offsetIdx = params.length + 2;
      const sql = `SELECT source_record_key, surah_number, ayah_number, text_original
                   FROM qke_search_verse_documents
                   WHERE ${whereSql}
                   ORDER BY surah_number, ayah_number
                   LIMIT $${limitIdx} OFFSET $${offsetIdx}`;
      const [countRes, dataRes] = await Promise.all([
        db.query<{ total: number | string }>(countSql, params),
        db.query<VerseRow>(sql, [...params, req.limit, req.offset])
      ]);
      total = Number(countRes.rows[0]?.total ?? 0);
      results = dataRes.rows;
    }

    return NextResponse.json(
      {
        query: req.query,
        mode: req.mode,
        normalized: req.normalize,
        pagination: { limit: req.limit, offset: req.offset, total },
        results
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Search query failed.' }, { status: 500 });
  }
}
