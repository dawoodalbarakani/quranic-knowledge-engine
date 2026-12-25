import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb, newUuid } from '@/lib/qke-db';
import {
  canManageCollections,
  tokenizeNormalizedWords,
  tokenizeOriginalWords
} from '@/lib/qke-patterns';
import { normalizeArabicText } from '@/lib/qke-validation';

function makePatternSlug(seed: string): string {
  return `pattern-${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 16)}`;
}

export const dynamic = 'force-dynamic';

type VerseDoc = {
  source_record_key: string;
  surah_number: number | string;
  ayah_number: number | string;
  text_original: string;
  normalized_text: string;
};

async function requireManager(request: Request) {
  const user = await authenticateBearer(request);
  if (!user) return { error: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }) };
  if (!canManageCollections(user.permissions)) {
    return { error: NextResponse.json({ error: 'Collection management permission required.' }, { status: 403 }) };
  }
  return { user };
}

export async function GET(request: Request) {
  const auth = await requireManager(request);
  if ('error' in auth) return auth.error;

  try {
    const db = getDb();
    const [collectionsRes, batchRes, indexedRes] = await Promise.all([
      db.query(
        `SELECT pc.id, pc.slug, pc.title_ar, pc.title_en, pc.description,
                pc.collection_kind, pc.matching_strategy, pc.pattern_original,
                pc.pattern_normalized, pc.token_count, pc.generation_method,
                pc.review_status, pc.created_at, pc.updated_at,
                COUNT(cv.collection_id) AS verse_count
         FROM qke_pattern_collections pc
         LEFT JOIN qke_pattern_collection_verses cv ON cv.collection_id = pc.id
         GROUP BY pc.id
         ORDER BY COALESCE(pc.updated_at, pc.created_at) DESC, verse_count DESC, pc.title_ar`
      ),
      db.query<{ id: string }>(
        "SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1"
      ),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_search_verse_documents')
    ]);

    const collections = collectionsRes.rows.map((r) => ({
      ...r,
      verse_count: Number((r as { verse_count?: number | string }).verse_count ?? 0)
    }));

    return NextResponse.json(
      {
        collections,
        hasImportedBatch: batchRes.rowCount > 0,
        indexedVerses: Number(indexedRes.rows[0]?.c ?? 0)
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load pattern collections.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireManager(request);
  if ('error' in auth) return auth.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const action = String(body.action ?? '').trim();
  const db = getDb();
  const nowIso = new Date().toISOString();

  if (action === 'generate') {
    const tokenLengthRaw = Number(body.tokenLength ?? 3);
    const minOccRaw = Number(body.minOccurrences ?? 3);
    const tokenLength = Number.isInteger(tokenLengthRaw) ? Math.min(5, Math.max(2, tokenLengthRaw)) : 3;
    const minOccurrences = Number.isInteger(minOccRaw) ? Math.min(100, Math.max(2, minOccRaw)) : 3;
    const kindFilter = String(body.kind ?? 'all');

    try {
      const batchRes = await db.query<{ id: string }>(
        "SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1"
      );
      const batchId = batchRes.rows[0]?.id;
      if (!batchId) {
        return NextResponse.json(
          { error: 'No imported Quran batch found. Import Uthmani JSON archives first.' },
          { status: 409 }
        );
      }

      const docsRes = await db.query<VerseDoc>(
        `SELECT source_record_key, surah_number, ayah_number, text_original, normalized_text
         FROM qke_search_verse_documents
         WHERE import_batch_id = $1
         ORDER BY surah_number, ayah_number`,
        [batchId]
      );

      type Candidate = {
        kind: 'verse_opening' | 'verse_ending' | 'surah_ending';
        strategy: 'prefix' | 'suffix';
        patternNorm: string;
        patternOriginal: string;
        rows: VerseDoc[];
      };

      const groups = new Map<string, Candidate>();
      const addCandidate = (
        kind: Candidate['kind'],
        strategy: Candidate['strategy'],
        patternNorm: string,
        patternOriginal: string,
        row: VerseDoc
      ) => {
        const key = `${kind}|${patternNorm}`;
        let group = groups.get(key);
        if (!group) {
          group = { kind, strategy, patternNorm, patternOriginal, rows: [] };
          groups.set(key, group);
        }
        group.rows.push(row);
      };

      const bySurah = new Map<number, VerseDoc[]>();
      for (const row of docsRes.rows) {
        const normTokens = tokenizeNormalizedWords(row.text_original);
        const origTokens = tokenizeOriginalWords(row.text_original);
        if (normTokens.length >= tokenLength && origTokens.length >= tokenLength) {
          if (kindFilter === 'all' || kindFilter === 'verse_opening') {
            addCandidate(
              'verse_opening',
              'prefix',
              normTokens.slice(0, tokenLength).join(' '),
              origTokens.slice(0, tokenLength).join(' '),
              row
            );
          }
          if (kindFilter === 'all' || kindFilter === 'verse_ending') {
            addCandidate(
              'verse_ending',
              'suffix',
              normTokens.slice(-tokenLength).join(' '),
              origTokens.slice(-tokenLength).join(' '),
              row
            );
          }
        }
        const sn = Number(row.surah_number);
        let list = bySurah.get(sn);
        if (!list) {
          list = [];
          bySurah.set(sn, list);
        }
        list.push(row);
      }

      if (kindFilter === 'all' || kindFilter === 'surah_ending') {
        for (const list of bySurah.values()) {
          const last = list.at(-1);
          if (!last) continue;
          const normTokens = tokenizeNormalizedWords(last.text_original);
          const origTokens = tokenizeOriginalWords(last.text_original);
          if (normTokens.length >= tokenLength && origTokens.length >= tokenLength) {
            addCandidate(
              'surah_ending',
              'suffix',
              normTokens.slice(-tokenLength).join(' '),
              origTokens.slice(-tokenLength).join(' '),
              last
            );
          }
        }
      }

      const qualified = [...groups.values()]
        .filter((g) => g.rows.length >= minOccurrences)
        .sort((a, b) => b.rows.length - a.rows.length)
        .slice(0, 120);

      let created = 0;
      let updated = 0;
      let verseLinks = 0;

      await db.withTransaction(async (client) => {
        for (const group of qualified) {
          const slug = makePatternSlug(`${group.kind}|${group.patternNorm}`);
          const existing = await client.query<{ id: string; review_status: string }>(
            'SELECT id, review_status FROM qke_pattern_collections WHERE slug = $1',
            [slug]
          );

          const titleEn =
            group.kind === 'verse_opening'
              ? `Opening (${tokenLength} words): ${group.patternOriginal}`
              : group.kind === 'verse_ending'
                ? `Ending (${tokenLength} words): ${group.patternOriginal}`
                : `Surah ending (${tokenLength} words): ${group.patternOriginal}`;
          const description =
            group.kind === 'verse_opening'
              ? `Repeated verse opening pattern (${group.rows.length} occurrences).`
              : group.kind === 'verse_ending'
                ? `Repeated verse ending pattern (${group.rows.length} occurrences).`
                : `Repeated surah ending pattern (${group.rows.length} occurrences).`;
          const metadata = {
            sourceBatch: batchId,
            occurrenceCount: group.rows.length,
            tokenLength,
            generatedBy: auth.user.displayName
          };

          let collectionId: string;
          if (existing.rows[0]) {
            collectionId = existing.rows[0].id;
            // Do not silently demote already approved/published collections back to draft
            await client.query(
              `UPDATE qke_pattern_collections
               SET title_ar = $1, title_en = $2, description = $3,
                   pattern_original = $4, pattern_normalized = $5,
                   token_count = $6, metadata = $7, updated_at = $8
               WHERE id = $9`,
              [
                group.patternOriginal,
                titleEn,
                description,
                group.patternOriginal,
                group.patternNorm,
                tokenLength,
                metadata,
                nowIso,
                collectionId
              ]
            );
            updated += 1;
          } else {
            collectionId = newUuid();
            await client.query(
              `INSERT INTO qke_pattern_collections
                 (id, slug, title_ar, title_en, description, collection_kind, matching_strategy,
                  pattern_original, pattern_normalized, token_count, generation_method,
                  generation_version, review_status, metadata, created_at, updated_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'prefix_suffix_scan','qke-patterns-0.2.0','draft',$11,$12,$13)`,
              [
                collectionId,
                slug,
                group.patternOriginal,
                titleEn,
                description,
                group.kind,
                group.strategy,
                group.patternOriginal,
                group.patternNorm,
                tokenLength,
                metadata,
                nowIso,
                nowIso
              ]
            );
            created += 1;
          }

          await client.query('DELETE FROM qke_pattern_collection_verses WHERE collection_id = $1', [collectionId]);
          for (let i = 0; i < group.rows.length; i += 1) {
            const row = group.rows[i]!;
            await client.query(
              `INSERT INTO qke_pattern_collection_verses
                 (collection_id, import_batch_id, source_record_key, surah_number, ayah_number,
                  match_excerpt, match_metadata, position)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [
                collectionId,
                batchId,
                row.source_record_key,
                Number(row.surah_number),
                Number(row.ayah_number),
                row.text_original,
                { pattern: group.patternNorm, match: group.strategy },
                i + 1
              ]
            );
            verseLinks += 1;
          }
        }
      });

      return NextResponse.json(
        {
          ok: true,
          batchId,
          tokenLength,
          minOccurrences,
          created,
          updated,
          totalCandidates: qualified.length,
          verseLinks
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    } catch {
      return NextResponse.json({ error: 'Pattern generation failed.' }, { status: 500 });
    }
  }

  if (action === 'create') {
    const titleAr = String(body.titleAr ?? '').trim().slice(0, 160);
    const titleEn = String(body.titleEn ?? '').trim().slice(0, 160);
    const description = String(body.description ?? '').trim().slice(0, 500) || null;
    const patternOriginal = String(body.pattern ?? '').trim().slice(0, 240);
    const mode = String(body.strategy ?? 'manual');

    if (!titleAr || !patternOriginal) {
      return NextResponse.json(
        { error: 'Arabic title and pattern text are required.' },
        { status: 400 }
      );
    }

    const patternNormalized = normalizeArabicText(patternOriginal);
    if (!patternNormalized) {
      return NextResponse.json({ error: 'Pattern text must contain searchable letters.' }, { status: 400 });
    }

    const strategy: 'prefix' | 'suffix' | 'manual' =
      mode === 'prefix' || mode === 'suffix' ? mode : 'manual';
    const collectionKind: 'verse_opening' | 'verse_ending' | 'manual' =
      strategy === 'prefix' ? 'verse_opening' : strategy === 'suffix' ? 'verse_ending' : 'manual';

    try {
      const batchRes = await db.query<{ id: string }>(
        "SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1"
      );
      const batchId = batchRes.rows[0]?.id;
      if (!batchId) {
        return NextResponse.json(
          { error: 'No imported Quran batch found. Import Uthmani JSON archives first.' },
          { status: 409 }
        );
      }

      const docsRes = await db.query<VerseDoc>(
        `SELECT source_record_key, surah_number, ayah_number, text_original, normalized_text
         FROM qke_search_verse_documents
         WHERE import_batch_id = $1
         ORDER BY surah_number, ayah_number`,
        [batchId]
      );

      const matches = docsRes.rows.filter((row) => {
        const hay = row.normalized_text || normalizeArabicText(row.text_original);
        if (strategy === 'prefix') return hay.startsWith(patternNormalized);
        if (strategy === 'suffix') return hay.endsWith(patternNormalized);
        return hay.includes(patternNormalized);
      });

      if (matches.length === 0) {
        return NextResponse.json(
          { error: 'No indexed verses match that pattern. Try adjusting the phrase or matching strategy.' },
          { status: 422 }
        );
      }

      const id = newUuid();
      const slug = makePatternSlug(`manual|${collectionKind}|${patternNormalized}|${id}`);
      const tokenCount = tokenizeNormalizedWords(patternNormalized).length || 1;

      await db.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO qke_pattern_collections
             (id, slug, title_ar, title_en, description, collection_kind, matching_strategy,
              pattern_original, pattern_normalized, token_count, generation_method,
              generation_version, review_status, metadata, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'manual','qke-patterns-0.2.0','draft',$11,$12,$13)`,
          [
            id,
            slug,
            titleAr,
            titleEn || titleAr,
            description,
            collectionKind,
            strategy,
            patternOriginal,
            patternNormalized,
            tokenCount,
            { sourceBatch: batchId, occurrenceCount: matches.length, createdBy: auth.user.displayName },
            nowIso,
            nowIso
          ]
        );

        for (let i = 0; i < matches.length; i += 1) {
          const row = matches[i]!;
          await client.query(
            `INSERT INTO qke_pattern_collection_verses
               (collection_id, import_batch_id, source_record_key, surah_number, ayah_number,
                match_excerpt, match_metadata, position)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              id,
              batchId,
              row.source_record_key,
              Number(row.surah_number),
              Number(row.ayah_number),
              row.text_original,
              { pattern: patternNormalized, match: strategy },
              i + 1
            ]
          );
        }
      });

      return NextResponse.json(
        {
          ok: true,
          id,
          verseCount: matches.length
        },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    } catch {
      return NextResponse.json({ error: 'Could not create pattern collection.' }, { status: 500 });
    }
  }

  return NextResponse.json({ error: 'Unsupported action. Use generate or create.' }, { status: 400 });
}
