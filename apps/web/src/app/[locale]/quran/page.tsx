import { QuranReader, type ReaderBookmark, type ReaderVerse, type SurahWithCount } from '@/components/quran/quran-reader';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { SURAH_META, getSurahMeta } from '@/lib/qke-surahs';

export const dynamic = 'force-dynamic';

export default async function QuranPage({
  params,
  searchParams
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ surah?: string; ayah?: string }>;
}) {
  const { locale } = await params;
  const { surah: rawSurah, ayah: rawAyah } = await searchParams;
  const requested = Number(rawSurah ?? 1);
  const initialMeta = getSurahMeta(requested) ?? SURAH_META[0]!;
  const parsedAyah = rawAyah ? Number.parseInt(rawAyah, 10) : NaN;
  const initialAyah =
    Number.isInteger(parsedAyah) && parsedAyah >= 1 && parsedAyah <= initialMeta.ayahCount
      ? parsedAyah
      : null;

  const currentUser = await getCurrentUser();
  let surahs: SurahWithCount[] = SURAH_META.map((s) => ({ ...s, indexedAyahs: 0 }));
  let totalIndexed = 0;
  let initialVerses: ReaderVerse[] = [];
  let initialBookmarks: ReaderBookmark[] = [];

  try {
    const db = getDb();
    const [countsRes, versesRes, wordsRes, bookmarksRes] = await Promise.all([
      db.query<{ surah_number: number | string; indexed_ayahs: number | string }>(
        `SELECT surah_number, COUNT(*) AS indexed_ayahs
         FROM qke_search_verse_documents
         WHERE import_batch_id = (SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1)
         GROUP BY surah_number`
      ),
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
        [initialMeta.number]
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
        [initialMeta.number]
      ),
      currentUser
        ? db.query<{
            id: string;
            surah_number: number | string;
            ayah_number: number | string;
            note: string | null;
            created_at: string;
          }>(
            `SELECT id, surah_number, ayah_number, note, created_at
             FROM qke_reading_bookmarks
             WHERE user_id = $1
             ORDER BY surah_number, ayah_number`,
            [currentUser.id]
          )
        : Promise.resolve({ rows: [], rowCount: 0 })
    ]);

    const byNum = new Map<number, number>();
    for (const row of countsRes.rows) {
      byNum.set(Number(row.surah_number), Number(row.indexed_ayahs));
    }
    surahs = SURAH_META.map((s) => ({ ...s, indexedAyahs: byNum.get(s.number) ?? 0 }));
    totalIndexed = surahs.reduce((sum, s) => sum + s.indexedAyahs, 0);

    const wordsByAyah = new Map<number, ReaderVerse['words']>();
    for (const w of wordsRes.rows) {
      const ayah = Number(w.ayah_number);
      let list = wordsByAyah.get(ayah);
      if (!list) {
        list = [];
        wordsByAyah.set(ayah, list);
      }
      list.push({
        sourceRecordKey: w.source_record_key,
        position: Number(w.word_position),
        text: w.text_original,
        occurrenceId: w.word_occurrence_id
      });
    }

    initialVerses = versesRes.rows.map((v) => ({
      sourceRecordKey: v.source_record_key,
      surah: Number(v.surah_number),
      ayah: Number(v.ayah_number),
      text: v.text_original,
      words: wordsByAyah.get(Number(v.ayah_number)) ?? []
    }));

    initialBookmarks = bookmarksRes.rows.map((b) => ({
      id: b.id,
      surahNumber: Number(b.surah_number),
      ayahNumber: Number(b.ayah_number),
      note: b.note ?? null,
      createdAt: b.created_at
    }));
  } catch {
    // Render honest empty state if DB is temporarily unavailable
  }

  const initialSurah = surahs[initialMeta.number - 1] ?? surahs[0]!;
  const canImport = Boolean(currentUser?.permissions.includes('qke.quran.import'));

  return (
    <QuranReader
      locale={locale}
      surahs={surahs}
      totalIndexed={totalIndexed}
      initialSurah={initialSurah}
      initialAyah={initialAyah}
      initialVerses={initialVerses}
      isAuthenticated={Boolean(currentUser)}
      canImport={canImport}
      initialBookmarks={initialBookmarks}
    />
  );
}
