import { NextResponse } from 'next/server';
import { getDb } from '@/lib/qke-db';
import { buildSearchRequest, qulWordSearchSql } from '@/lib/qke-qul';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  let search;
  try {
    search = buildSearchRequest(Object.fromEntries(new URL(request.url).searchParams.entries()));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid search request.' }, { status: 400 });
  }
  try {
    const db = getDb();
    const sql = qulWordSearchSql(search);
    const [count, result] = await Promise.all([
      db.query<{ total: number | string }>(sql.countText, sql.countValues),
      db.query(sql.text, sql.values)
    ]);
    return NextResponse.json({
      query: search.query,
      mode: search.mode,
      normalized: search.normalize,
      pagination: { limit: search.limit, offset: search.offset, total: Number(count.rows[0]?.total ?? 0) },
      results: result.rows
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Word search query failed.' }, { status: 500 });
  }
}
