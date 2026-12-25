import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import { getSurahMeta } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

type BookmarkRow = {
  id: string;
  surah_number: number | string;
  ayah_number: number | string;
  note: string | null;
  created_at: string;
};

function mapRow(row: BookmarkRow) {
  return {
    id: row.id,
    surahNumber: Number(row.surah_number),
    ayahNumber: Number(row.ayah_number),
    note: row.note ?? null,
    createdAt: row.created_at
  };
}

export async function GET(request: Request) {
  const user = await authenticateBearer(request);
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  try {
    const db = getDb();
    const res = await db.query<BookmarkRow>(
      `SELECT id, surah_number, ayah_number, note, created_at
       FROM qke_reading_bookmarks
       WHERE user_id = $1
       ORDER BY surah_number, ayah_number`,
      [user.id]
    );
    return NextResponse.json(
      { bookmarks: res.rows.map(mapRow) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load bookmarks.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await authenticateBearer(request);
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  let body: { surahNumber?: unknown; ayahNumber?: unknown; note?: unknown };
  try {
    body = (await request.json()) as { surahNumber?: unknown; ayahNumber?: unknown; note?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const surahNumber = Number(body.surahNumber);
  const ayahNumber = Number(body.ayahNumber);
  const meta = Number.isInteger(surahNumber) ? getSurahMeta(surahNumber) : undefined;
  if (!meta) {
    return NextResponse.json({ error: 'surahNumber must be between 1 and 114.' }, { status: 400 });
  }
  if (!Number.isInteger(ayahNumber) || ayahNumber < 1 || ayahNumber > meta.ayahCount) {
    return NextResponse.json(
      { error: `ayahNumber must be between 1 and ${meta.ayahCount} for surah ${surahNumber}.` },
      { status: 400 }
    );
  }

  const note =
    typeof body.note === 'string' && body.note.trim().length > 0
      ? body.note.trim().slice(0, 500)
      : null;

  try {
    const db = getDb();
    const existing = await db.query<BookmarkRow>(
      `SELECT id, surah_number, ayah_number, note, created_at
       FROM qke_reading_bookmarks
       WHERE user_id = $1 AND surah_number = $2 AND ayah_number = $3`,
      [user.id, surahNumber, ayahNumber]
    );
    if (existing.rows[0]) {
      if (note !== null) {
        await db.query(
          'UPDATE qke_reading_bookmarks SET note = $1 WHERE id = $2 AND user_id = $3',
          [note, existing.rows[0].id, user.id]
        );
      }
      return NextResponse.json(
        {
          bookmark: mapRow({
            ...existing.rows[0],
            note: note !== null ? note : existing.rows[0].note
          }),
          created: false
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const id = newUuid();
    const createdAt = new Date().toISOString();
    await db.query(
      `INSERT INTO qke_reading_bookmarks (id, user_id, surah_number, ayah_number, note, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.id, surahNumber, ayahNumber, note, createdAt]
    );
    return NextResponse.json(
      { bookmark: { id, surahNumber, ayahNumber, note, createdAt }, created: true },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not save bookmark.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await authenticateBearer(request);
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const id = url.searchParams.get('id')?.trim();
  const surahRaw = url.searchParams.get('surahNumber');
  const ayahRaw = url.searchParams.get('ayahNumber');

  try {
    const db = getDb();
    if (id) {
      await db.query('DELETE FROM qke_reading_bookmarks WHERE id = $1 AND user_id = $2', [id, user.id]);
      return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const surahNumber = Number(surahRaw);
    const ayahNumber = Number(ayahRaw);
    if (!Number.isInteger(surahNumber) || !Number.isInteger(ayahNumber)) {
      return NextResponse.json({ error: 'Provide id or surahNumber and ayahNumber.' }, { status: 400 });
    }
    await db.query(
      'DELETE FROM qke_reading_bookmarks WHERE user_id = $1 AND surah_number = $2 AND ayah_number = $3',
      [user.id, surahNumber, ayahNumber]
    );
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not delete bookmark.' }, { status: 500 });
  }
}
