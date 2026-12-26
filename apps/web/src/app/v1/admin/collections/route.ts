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
import { generatePatternCollections } from '../../../../../../../scripts/generate-pattern-collections.mjs';

function makePatternSlug(seed: string): string {
  return `pattern-${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 16)}`;
}

export const dynamic = 'force-dynamic';

type VerseDoc = {
  dataset_key: string;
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
    const [collectionsRes, datasetRes, indexedRes] = await Promise.all([
      db.query(
        `WITH verse_links AS (
           SELECT collection_id FROM qke_pattern_collection_verses
           UNION ALL SELECT collection_id FROM qke_pattern_collection_qul_verses
         ), verse_counts AS (
           SELECT collection_id,COUNT(*) AS verse_count FROM verse_links GROUP BY collection_id
         )
         SELECT pc.id,pc.slug,pc.title_ar,pc.title_en,pc.description,
                pc.collection_kind,pc.matching_strategy,pc.pattern_original,
                pc.pattern_normalized,pc.token_count,pc.generation_method,
                pc.review_status,pc.parent_collection_id,parent.title_ar AS parent_title_ar,
                pc.created_at,pc.updated_at,COALESCE(vc.verse_count,0) AS verse_count
         FROM qke_pattern_collections pc
         LEFT JOIN verse_counts vc ON vc.collection_id=pc.id
         LEFT JOIN qke_pattern_collections parent ON parent.id=pc.parent_collection_id
         ORDER BY COALESCE(pc.updated_at,pc.created_at) DESC,verse_count DESC,pc.title_ar`
      ),
      db.query(
        `SELECT dataset_key FROM qke_qul_datasets
         WHERE imported=true AND resource_path='quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip'`
      ),
      db.query(
        `SELECT COUNT(*) AS c FROM qke_qul_records
         WHERE dataset_key IN (SELECT dataset_key FROM qke_qul_datasets
           WHERE imported=true AND resource_path='quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip')
           AND record_kind='verse_text'`
      )
    ]);

    const collections = collectionsRes.rows.map((r) => ({
      ...r,
      verse_count: Number((r as { verse_count?: number | string }).verse_count ?? 0)
    }));

    return NextResponse.json(
      {
        collections,
        hasImportedBatch: datasetRes.rowCount > 0,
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
    const tokenLengthRaw = Number(body.tokenLength ?? 5);
    const minOccRaw = Number(body.minOccurrences ?? 2);
    const tokenLength = Number.isInteger(tokenLengthRaw) ? Math.min(10, Math.max(1, tokenLengthRaw)) : 5;
    const minOccurrences = Number.isInteger(minOccRaw) ? Math.min(100, Math.max(2, minOccRaw)) : 2;
    try {
      const result = await generatePatternCollections({
        databaseUrl: process.env.DATABASE_URL,
        maxTokens: tokenLength,
        minOccurrences,
        kindFilter: ['all','verse_opening','verse_ending','surah_ending'].includes(String(body.kind)) ? String(body.kind) as 'all' | 'verse_opening' | 'verse_ending' | 'surah_ending' : 'all'
      });
      return NextResponse.json(
        { ok: true, ...result, tokenLength, generatedBy: auth.user.displayName },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Pattern generation failed.' },
        { status: 500 }
      );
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
      const docsRes = await db.query<VerseDoc>(
        `SELECT s.dataset_key,s.record_key AS source_record_key,
                s.surah_number,s.ayah_number,d.text_original,
                s.text_search AS normalized_text
         FROM qke_qul_records s
         JOIN qke_qul_datasets sd ON sd.dataset_key=s.dataset_key
           AND sd.imported=true
           AND sd.resource_path='quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip'
         JOIN qke_qul_records d ON d.record_kind='verse_text'
           AND d.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
             WHERE imported=true AND resource_path='quran-script/uthmani-ayah-by-ayah/uthmani.json.zip')
           AND d.surah_number=s.surah_number AND d.ayah_number=s.ayah_number
         WHERE s.record_kind='verse_text'
         ORDER BY s.surah_number,s.ayah_number`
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
            { source: 'QUL', occurrenceCount: matches.length, createdBy: auth.user.displayName },
            nowIso,
            nowIso
          ]
        );

        for (let i = 0; i < matches.length; i += 1) {
          const row = matches[i]!;
          await client.query(
            `INSERT INTO qke_pattern_collection_qul_verses
               (collection_id,dataset_key,record_key,surah_number,ayah_number,
                match_excerpt,match_metadata,position)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              id,
              row.dataset_key,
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
