import { normalizeArabic, slugifyPattern, tokenizeNormalizedWords, tokenizeOriginalWords } from './arabic.js';
import { hashSecret, newId, sha256Hex } from './crypto.js';
import { findSurah, SURAH_LIST } from './surahs.js';
import type { McpDb, McpToolContext, McpToolDefinition } from './types.js';
import { WIDGET_URIS } from './widgets.js';

function numArg(args: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const raw = Number(args[key]);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

function strArg(args: Record<string, unknown>, key: string): string {
  return typeof args[key] === 'string' ? args[key].trim() : '';
}

async function getLatestImportBatchId(db: McpDb): Promise<string | null> {
  const res = await db.query<{ id: string }>(
    "SELECT id FROM import_batches WHERE status = 'imported' ORDER BY completed_at DESC LIMIT 1"
  );
  return res.rows[0]?.id ?? null;
}

interface PatternCandidate {
  kind: 'verse_opening' | 'verse_ending' | 'surah_ending';
  matchingStrategy: 'prefix' | 'suffix';
  patternNormalized: string;
  patternOriginal: string;
  tokenCount: number;
  matches: Array<{
    importBatchId: string;
    sourceRecordKey: string;
    surahNumber: number;
    ayahNumber: number;
    excerpt: string;
  }>;
}

async function scanPatternCandidates(
  db: McpDb,
  kind: 'verse_opening' | 'verse_ending' | 'surah_ending',
  tokenLength: number,
  minOccurrences: number,
  maxCandidates = 80
): Promise<{ batchId: string | null; candidates: PatternCandidate[] }> {
  const batchId = await getLatestImportBatchId(db);
  if (!batchId) return { batchId: null, candidates: [] };

  const versesRes = await db.query<{
    import_batch_id: string;
    source_record_key: string;
    surah_number: number;
    ayah_number: number;
    text_original: string;
    normalized_text: string;
  }>(
    `SELECT import_batch_id, source_record_key, surah_number, ayah_number, text_original, normalized_text
     FROM qke_search_verse_documents
     WHERE import_batch_id = $1
     ORDER BY surah_number, ayah_number`,
    [batchId]
  );

  let rows = versesRes.rows;
  if (kind === 'surah_ending') {
    const lastBySurah = new Map<number, (typeof rows)[number]>();
    for (const r of rows) {
      const prev = lastBySurah.get(Number(r.surah_number));
      if (!prev || Number(r.ayah_number) > Number(prev.ayah_number)) {
        lastBySurah.set(Number(r.surah_number), r);
      }
    }
    rows = [...lastBySurah.values()];
  }

  const buckets = new Map<string, PatternCandidate>();
  const matchingStrategy: 'prefix' | 'suffix' = kind === 'verse_opening' ? 'prefix' : 'suffix';

  for (const row of rows) {
    const normTokens = tokenizeNormalizedWords(row.normalized_text || row.text_original);
    const origTokens = tokenizeOriginalWords(row.text_original);
    if (normTokens.length < tokenLength || origTokens.length < tokenLength) continue;

    const sliceNorm =
      kind === 'verse_opening'
        ? normTokens.slice(0, tokenLength)
        : normTokens.slice(normTokens.length - tokenLength);
    const sliceOrig =
      kind === 'verse_opening'
        ? origTokens.slice(0, tokenLength)
        : origTokens.slice(origTokens.length - tokenLength);

    const key = sliceNorm.join(' ');
    if (!key) continue;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        kind,
        matchingStrategy,
        patternNormalized: key,
        patternOriginal: sliceOrig.join(' '),
        tokenCount: tokenLength,
        matches: []
      };
      buckets.set(key, bucket);
    }
    bucket.matches.push({
      importBatchId: row.import_batch_id,
      sourceRecordKey: row.source_record_key,
      surahNumber: Number(row.surah_number),
      ayahNumber: Number(row.ayah_number),
      excerpt: sliceOrig.join(' ')
    });
  }

  const candidates = [...buckets.values()]
    .filter((c) => c.matches.length >= minOccurrences)
    .sort((a, b) => b.matches.length - a.matches.length || a.patternNormalized.localeCompare(b.patternNormalized))
    .slice(0, maxCandidates);

  return { batchId, candidates };
}

export const DATA_AND_GOVERNANCE_TOOLS: McpToolDefinition[] = [
  // ── Domain 1: Quran Reader & Analysis ──────────────────────────────────────
  {
    name: 'quran_list_surahs',
    title: 'List Quran Surahs',
    titleAr: 'عرض قائمة السور',
    description: 'List all 114 Quran surahs with Arabic/English names, ayah counts, and revelation place.',
    domain: 'quran',
    requiredScope: 'quran:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.quranReader,
    inputSchema: {
      type: 'object',
      properties: {
        place: { type: 'string', enum: ['all', 'meccan', 'medinan'], description: 'Filter by revelation place.' }
      }
    },
    execute: async (args) => {
      const place = strArg(args, 'place');
      const surahs =
        place === 'meccan' || place === 'medinan' ? SURAH_LIST.filter((s) => s.place === place) : SURAH_LIST;
      return {
        text: `Returned ${surahs.length} surahs.`,
        data: { surahs, total: surahs.length }
      };
    }
  },
  {
    name: 'quran_get_ayah',
    title: 'Get Quran Ayah Range',
    titleAr: 'قراءة آية أو نطاق آيات',
    description: 'Retrieve exact Uthmani Quran text for a surah and ayah range from the verified imported database.',
    domain: 'quran',
    requiredScope: 'quran:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.quranReader,
    inputSchema: {
      type: 'object',
      properties: {
        surah: { type: 'integer', minimum: 1, maximum: 114 },
        startAyah: { type: 'integer', minimum: 1 },
        endAyah: { type: 'integer', minimum: 1 }
      },
      required: ['surah']
    },
    execute: async (args, ctx) => {
      const surahNum = numArg(args, 'surah', 1, 1, 114);
      const surah = findSurah(surahNum)!;
      const startAyah = numArg(args, 'startAyah', 1, 1, surah.ayahs);
      const endAyah = numArg(args, 'endAyah', startAyah, startAyah, Math.min(surah.ayahs, startAyah + 29));

      const res = await ctx.db.query<{
        surah_number: number;
        ayah_number: number;
        text_original: string;
        source_record_key: string;
        import_batch_id: string;
      }>(
        `SELECT surah_number, ayah_number, text_original, source_record_key, import_batch_id
         FROM qke_search_verse_documents
         WHERE surah_number = $1 AND ayah_number >= $2 AND ayah_number <= $3
         ORDER BY ayah_number`,
        [surahNum, startAyah, endAyah]
      );

      const verses = res.rows.map((r) => ({
        ...r,
        surah_name_ar: surah.nameAr,
        surah_name_en: surah.nameEn,
        reader_url: `${ctx.publicBaseUrl}/ar/quran?surah=${r.surah_number}&ayah=${r.ayah_number}`
      }));

      const text =
        verses.length === 0
          ? `No imported verses found for Surah ${surah.nameEn} (${surahNum}:${startAyah}-${endAyah}). Import verified Uthmani archives first.`
          : verses.map((v) => `[${v.surah_number}:${v.ayah_number}] ${v.text_original}`).join('\n');

      return {
        text,
        data: {
          surah: surahNum,
          surahNameAr: surah.nameAr,
          surahNameEn: surah.nameEn,
          startAyah,
          endAyah,
          verses
        }
      };
    }
  },
  {
    name: 'quran_get_word_analysis',
    title: 'Inspect Word Morphology',
    titleAr: 'فحص تحليل الكلمة الصرفي',
    description: 'Fetch verified word occurrence details and morphology analyses (root, lemma, POS, provenance, review status) if indexed.',
    domain: 'quran',
    requiredScope: 'quran:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.quranReader,
    inputSchema: {
      type: 'object',
      properties: {
        surah: { type: 'integer', minimum: 1, maximum: 114 },
        ayah: { type: 'integer', minimum: 1 },
        position: { type: 'integer', minimum: 1 }
      },
      required: ['surah', 'ayah', 'position']
    },
    execute: async (args, ctx) => {
      const surah = numArg(args, 'surah', 1, 1, 114);
      const ayah = numArg(args, 'ayah', 1, 1, 286);
      const position = numArg(args, 'position', 1, 1, 200);

      const wordRes = await ctx.db.query<Record<string, unknown>>(
        `SELECT o.id, o.source_text, o.position, o.source_record_key, o.canonical_occurrence_key,
                v.surah_number, v.ayah_number, vd.text_original AS verse_text
         FROM quran_word_occurrences o
         JOIN quran_verses v ON v.id = o.verse_id
         LEFT JOIN qke_search_verse_documents vd
           ON vd.import_batch_id = o.import_batch_id
          AND vd.surah_number = v.surah_number
          AND vd.ayah_number = v.ayah_number
         WHERE v.surah_number = $1 AND v.ayah_number = $2 AND o.position = $3
         LIMIT 1`,
        [surah, ayah, position]
      );
      const word = wordRes.rows[0];
      if (!word) {
        return {
          text: `No indexed word occurrence found at ${surah}:${ayah}:${position}.`,
          data: { found: false, coordinate: `${surah}:${ayah}:${position}`, analyses: [] }
        };
      }

      const analysisRes = await ctx.db.query<Record<string, unknown>>(
        `SELECT wa.id, wa.part_of_speech, wa.features, wa.review_status, wa.confidence,
                wa.source_version, wa.reviewed_at, wa.reviewed_by, wa.review_rationale,
                l.lemma_text, r.root_text, d.dataset_key, d.license_status
         FROM word_analyses wa
         LEFT JOIN lemmas l ON l.id = wa.lemma_id
         LEFT JOIN roots r ON r.id = wa.root_id
         LEFT JOIN qke_morphology_source_datasets d ON d.id = wa.source_dataset_id
         WHERE wa.word_occurrence_id = $1`,
        [word.id]
      );

      return {
        text: `Word ${String(word.source_text)} at ${surah}:${ayah}:${position} — ${analysisRes.rowCount} morphology analysis record(s).`,
        data: {
          found: true,
          coordinate: `${surah}:${ayah}:${position}`,
          word,
          analyses: analysisRes.rows
        }
      };
    }
  },
  {
    name: 'quran_corpus_stats',
    title: 'Corpus & Platform Statistics',
    titleAr: 'إحصاءات المصحف والمنصة',
    description: 'Return real counts of imported batches, verses, words, roots, lemmas, collections, bookmarks, and morphology statuses.',
    domain: 'quran',
    requiredScope: 'quran:read',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: async (_args, ctx) => {
      const count = async (sql: string) => {
        const r = await ctx.db.query<{ c: number | string }>(sql);
        return Number(r.rows[0]?.c ?? 0);
      };
      const [
        importedBatches,
        indexedVerses,
        indexedWords,
        roots,
        lemmas,
        collectionsTotal,
        collectionsPublished,
        bookmarks,
        morphologyTotal,
        morphologyReviewed,
        licenseDatasets
      ] = await Promise.all([
        count("SELECT COUNT(*) AS c FROM import_batches WHERE status = 'imported'"),
        count('SELECT COUNT(*) AS c FROM qke_search_verse_documents'),
        count('SELECT COUNT(*) AS c FROM qke_search_word_documents'),
        count('SELECT COUNT(*) AS c FROM roots'),
        count('SELECT COUNT(*) AS c FROM lemmas'),
        count('SELECT COUNT(*) AS c FROM qke_pattern_collections'),
        count("SELECT COUNT(*) AS c FROM qke_pattern_collections WHERE review_status IN ('approved', 'published')"),
        count('SELECT COUNT(*) AS c FROM qke_reading_bookmarks'),
        count('SELECT COUNT(*) AS c FROM word_analyses'),
        count("SELECT COUNT(*) AS c FROM word_analyses WHERE review_status = 'reviewed'"),
        count('SELECT COUNT(*) AS c FROM qke_morphology_source_datasets')
      ]);

      const stats = {
        driver: ctx.db.driver,
        importedBatches,
        indexedVerses,
        indexedWords,
        roots,
        lemmas,
        collectionsTotal,
        collectionsPublished,
        bookmarks,
        morphologyTotal,
        morphologyReviewed,
        licenseDatasets
      };
      return {
        text: `Corpus stats (${ctx.db.driver}): ${indexedVerses} verses, ${indexedWords} words, ${collectionsPublished}/${collectionsTotal} published collections, ${morphologyReviewed}/${morphologyTotal} reviewed morphology analyses.`,
        data: stats
      };
    }
  },

  // ── Domain 2: Search & Discovery ───────────────────────────────────────────
  {
    name: 'search_verses',
    title: 'Search Quran Verses',
    titleAr: 'البحث في الآيات',
    description: 'Search indexed Quran verses with exact total hit count, normalization option, surah filter, and pagination.',
    domain: 'search',
    requiredScope: 'search:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.searchExplorer,
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Arabic query string.' },
        normalize: { type: 'boolean', description: 'Normalize diacritics/alef variants (default true).' },
        surah: { type: 'integer', minimum: 1, maximum: 114 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        offset: { type: 'integer', minimum: 0 }
      },
      required: ['q']
    },
    execute: async (args, ctx) => {
      const q = strArg(args, 'q');
      if (!q) throw new Error('Query parameter q is required.');
      const normalize = args.normalize !== false;
      const needle = normalize ? normalizeArabic(q) : q;
      const escaped = needle.replace(/[\\%_]/g, '\\$&');
      const limit = numArg(args, 'limit', 15, 1, 50);
      const offset = numArg(args, 'offset', 0, 0, 10_000);
      const col = normalize ? 'normalized_text' : 'text_original';
      const params: unknown[] = [`%${escaped}%`];
      const clauses = [`${col} LIKE $1 ESCAPE '\\'`];
      if (args.surah !== undefined && Number.isFinite(Number(args.surah))) {
        params.push(numArg(args, 'surah', 1, 1, 114));
        clauses.push(`surah_number = $${params.length}`);
      }
      const where = `WHERE ${clauses.join(' AND ')}`;
      const countRes = await ctx.db.query<{ c: number | string }>(
        `SELECT COUNT(*) AS c FROM qke_search_verse_documents ${where}`,
        params
      );
      const total = Number(countRes.rows[0]?.c ?? 0);
      const rowsRes = await ctx.db.query<{
        surah_number: number;
        ayah_number: number;
        text_original: string;
        normalized_text: string;
      }>(
        `SELECT surah_number, ayah_number, text_original, normalized_text
         FROM qke_search_verse_documents ${where}
         ORDER BY surah_number, ayah_number
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      );

      const results = rowsRes.rows.map((r) => {
        const s = findSurah(Number(r.surah_number));
        return {
          ...r,
          surah_name_ar: s?.nameAr ?? '',
          surah_name_en: s?.nameEn ?? '',
          reader_url: `${ctx.publicBaseUrl}/ar/quran?surah=${r.surah_number}&ayah=${r.ayah_number}`
        };
      });

      return {
        text: `Found ${total} matching verse(s) for "${q}" (showing ${results.length} from offset ${offset}).`,
        data: { query: q, normalize, total, limit, offset, results }
      };
    }
  },
  {
    name: 'search_words',
    title: 'Search Quran Words',
    titleAr: 'البحث في الكلمات',
    description: 'Search indexed word occurrences with exact total count, optional surah filter, and pagination.',
    domain: 'search',
    requiredScope: 'search:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.searchExplorer,
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string' },
        normalize: { type: 'boolean' },
        surah: { type: 'integer', minimum: 1, maximum: 114 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        offset: { type: 'integer', minimum: 0 }
      },
      required: ['q']
    },
    execute: async (args, ctx) => {
      const q = strArg(args, 'q');
      if (!q) throw new Error('Query parameter q is required.');
      const normalize = args.normalize !== false;
      const needle = normalize ? normalizeArabic(q) : q;
      const escaped = needle.replace(/[\\%_]/g, '\\$&');
      const limit = numArg(args, 'limit', 20, 1, 50);
      const offset = numArg(args, 'offset', 0, 0, 50_000);
      const col = normalize ? 'normalized_text' : 'text_original';
      const params: unknown[] = [`%${escaped}%`];
      const clauses = [`${col} LIKE $1 ESCAPE '\\'`];
      if (args.surah !== undefined && Number.isFinite(Number(args.surah))) {
        params.push(numArg(args, 'surah', 1, 1, 114));
        clauses.push(`surah_number = $${params.length}`);
      }
      const where = `WHERE ${clauses.join(' AND ')}`;
      const countRes = await ctx.db.query<{ c: number | string }>(
        `SELECT COUNT(*) AS c FROM qke_search_word_documents ${where}`,
        params
      );
      const total = Number(countRes.rows[0]?.c ?? 0);
      const rowsRes = await ctx.db.query<Record<string, unknown>>(
        `SELECT surah_number, ayah_number, word_position, text_original, normalized_text
         FROM qke_search_word_documents ${where}
         ORDER BY surah_number, ayah_number, word_position
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      );
      const results = rowsRes.rows.map((r) => {
        const s = findSurah(Number(r.surah_number));
        return {
          ...r,
          surah_name_ar: s?.nameAr ?? '',
          reader_url: `${ctx.publicBaseUrl}/ar/quran?surah=${r.surah_number}&ayah=${r.ayah_number}`
        };
      });
      return {
        text: `Found ${total} word occurrence(s) for "${q}" (showing ${results.length}).`,
        data: { query: q, normalize, total, limit, offset, results }
      };
    }
  },
  {
    name: 'search_occurrences_by_root_or_lemma',
    title: 'Search By Root or Lemma',
    titleAr: 'البحث بالجذر أو اللفظ المعجمي',
    description: 'Query verified occurrences linked to a root or lemma in the database without guessing unindexed roots.',
    domain: 'search',
    requiredScope: 'search:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.searchExplorer,
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['root', 'lemma'] },
        value: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50 }
      },
      required: ['kind', 'value']
    },
    execute: async (args, ctx) => {
      const kind = strArg(args, 'kind') === 'lemma' ? 'lemma' : 'root';
      const value = strArg(args, 'value');
      if (!value) throw new Error('value is required.');
      const limit = numArg(args, 'limit', 25, 1, 50);

      const joinCol = kind === 'root' ? 'r.root_text' : 'l.lemma_text';
      const res = await ctx.db.query<Record<string, unknown>>(
        `SELECT v.surah_number, v.ayah_number, o.position AS word_position, o.source_text AS text_original,
                wa.review_status, wa.part_of_speech, r.root_text, l.lemma_text
         FROM word_analyses wa
         JOIN quran_word_occurrences o ON o.id = wa.word_occurrence_id
         JOIN quran_verses v ON v.id = o.verse_id
         LEFT JOIN roots r ON r.id = wa.root_id
         LEFT JOIN lemmas l ON l.id = wa.lemma_id
         WHERE ${joinCol} = $1
         ORDER BY v.surah_number, v.ayah_number, o.position
         LIMIT $2`,
        [value, limit]
      );
      return {
        text: `Found ${res.rowCount} indexed occurrence(s) for ${kind} "${value}".`,
        data: { kind, value, total: res.rowCount, results: res.rows }
      };
    }
  },

  // ── Domain 3: Pattern Collections ──────────────────────────────────────────
  {
    name: 'collections_list',
    title: 'List Pattern Collections',
    titleAr: 'عرض مجموعات الأنماط',
    description: 'List pattern collections with optional kind, status, and keyword filters and real verse counts.',
    domain: 'collections',
    requiredScope: 'collections:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.patternCollection,
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['all', 'verse_opening', 'verse_ending', 'surah_ending', 'custom'] },
        status: { type: 'string', enum: ['all', 'draft', 'under_review', 'approved', 'published', 'rejected', 'retired'] },
        q: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 }
      }
    },
    execute: async (args, ctx) => {
      const kind = strArg(args, 'kind');
      const status = strArg(args, 'status');
      const q = strArg(args, 'q');
      const limit = numArg(args, 'limit', 40, 1, 100);
      const canSeeDrafts = ctx.principal.scopes.includes('collections:write') || ctx.principal.scopes.includes('collections:admin');

      const clauses: string[] = [];
      const params: unknown[] = [];

      if (!canSeeDrafts) {
        clauses.push("pc.review_status IN ('approved', 'published')");
      } else if (status && status !== 'all') {
        params.push(status);
        clauses.push(`pc.review_status = $${params.length}`);
      }
      if (kind && kind !== 'all') {
        params.push(kind);
        clauses.push(`pc.collection_kind = $${params.length}`);
      }
      if (q) {
        const escaped = q.replace(/[\\%_]/g, '\\$&');
        params.push(`%${escaped}%`);
        const p = `$${params.length}`;
        clauses.push(
          ctx.db.driver === 'postgres'
            ? `(pc.title_ar ILIKE ${p} ESCAPE '\\' OR COALESCE(pc.title_en,'') ILIKE ${p} ESCAPE '\\' OR pc.pattern_original ILIKE ${p} ESCAPE '\\')`
            : `(LOWER(pc.title_ar) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(COALESCE(pc.title_en,'')) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(pc.pattern_original) LIKE LOWER(${p}) ESCAPE '\\')`
        );
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const res = await ctx.db.query<Record<string, unknown>>(
        `SELECT pc.id, pc.slug, pc.title_ar, pc.title_en, pc.description, pc.collection_kind,
                pc.matching_strategy, pc.pattern_original, pc.token_count, pc.review_status,
                COUNT(cv.collection_id) AS verse_count
         FROM qke_pattern_collections pc
         LEFT JOIN qke_pattern_collection_verses cv ON cv.collection_id = pc.id
         ${where}
         GROUP BY pc.id
         ORDER BY verse_count DESC, pc.title_ar
         LIMIT $${params.length + 1}`,
        [...params, limit]
      );
      const collections = res.rows.map((r) => ({ ...r, verse_count: Number(r.verse_count ?? 0) }));
      return {
        text: `Returned ${collections.length} pattern collection(s).`,
        data: { total: collections.length, collections }
      };
    }
  },
  {
    name: 'collections_get',
    title: 'Inspect Pattern Collection',
    titleAr: 'عرض تفاصيل مجموعة أنماط',
    description: 'Fetch metadata and matched Quran verses for a specific pattern collection ID or slug.',
    domain: 'collections',
    requiredScope: 'collections:read',
    readOnly: true,
    outputTemplate: WIDGET_URIS.patternCollection,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Collection UUID or slug.' } },
      required: ['id']
    },
    execute: async (args, ctx) => {
      const idOrSlug = strArg(args, 'id');
      if (!idOrSlug) throw new Error('id is required.');
      const colRes = await ctx.db.query<Record<string, unknown>>(
        'SELECT * FROM qke_pattern_collections WHERE CAST(id AS TEXT) = $1 OR slug = $1 LIMIT 1',
        [idOrSlug]
      );
      const collection = colRes.rows[0];
      if (!collection) throw new Error('Pattern collection not found.');
      const canSeeDrafts = ctx.principal.scopes.includes('collections:write') || ctx.principal.scopes.includes('collections:admin');
      if (!canSeeDrafts && !['approved', 'published'].includes(String(collection.review_status))) {
        throw new Error('This collection is not published.');
      }

      const versesRes = await ctx.db.query<Record<string, unknown>>(
        `SELECT cv.surah_number, cv.ayah_number, cv.match_excerpt, cv.position,
                vd.text_original
         FROM qke_pattern_collection_verses cv
         LEFT JOIN qke_search_verse_documents vd
           ON vd.import_batch_id = cv.import_batch_id AND vd.source_record_key = cv.source_record_key
         WHERE cv.collection_id = $1
         ORDER BY cv.position`,
        [collection.id]
      );
      return {
        text: `Collection "${String(collection.title_ar)}" (${String(collection.review_status)}) with ${versesRes.rowCount} matched verse(s).`,
        data: { collection, verses: versesRes.rows }
      };
    }
  },
  {
    name: 'collections_analyze_candidates',
    title: 'Analyze Pattern Candidates',
    titleAr: 'تحليل مرشحي الأنماط',
    description: 'Non-destructive scan over imported verses for recurring openings, endings, or surah endings.',
    domain: 'collections',
    requiredScope: 'collections:read',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['verse_opening', 'verse_ending', 'surah_ending'] },
        tokenLength: { type: 'integer', minimum: 2, maximum: 5 },
        minOccurrences: { type: 'integer', minimum: 2, maximum: 100 },
        maxCandidates: { type: 'integer', minimum: 1, maximum: 80 }
      }
    },
    execute: async (args, ctx) => {
      const kind = (['verse_opening', 'verse_ending', 'surah_ending'].includes(strArg(args, 'kind'))
        ? strArg(args, 'kind')
        : 'verse_opening') as 'verse_opening' | 'verse_ending' | 'surah_ending';
      const tokenLength = numArg(args, 'tokenLength', 2, 2, 5);
      const minOccurrences = numArg(args, 'minOccurrences', 3, 2, 100);
      const maxCandidates = numArg(args, 'maxCandidates', 25, 1, 80);

      const { batchId, candidates } = await scanPatternCandidates(ctx.db, kind, tokenLength, minOccurrences, maxCandidates);
      if (!batchId) {
        return {
          text: 'No imported Quran batch found yet. Import verified Uthmani JSON archives before scanning.',
          data: { batchId: null, candidates: [] }
        };
      }
      return {
        text: `Scanned batch ${batchId}: found ${candidates.length} candidate(s) for ${kind} (len=${tokenLength}, min=${minOccurrences}).`,
        data: {
          batchId,
          kind,
          tokenLength,
          minOccurrences,
          candidates: candidates.map((c) => ({
            pattern_original: c.patternOriginal,
            pattern_normalized: c.patternNormalized,
            occurrences: c.matches.length,
            sample_refs: c.matches.slice(0, 5).map((m) => `${m.surahNumber}:${m.ayahNumber}`)
          }))
        }
      };
    }
  },
  {
    name: 'collections_generate_drafts',
    title: 'Generate Pattern Drafts',
    titleAr: 'توليد مسودات الأنماط',
    description: 'Run deterministic candidate scanning and persist matching pattern collections as drafts (never overwrites published status).',
    domain: 'collections',
    requiredScope: 'collections:write',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['verse_opening', 'verse_ending', 'surah_ending'] },
        tokenLength: { type: 'integer', minimum: 2, maximum: 5 },
        minOccurrences: { type: 'integer', minimum: 2, maximum: 100 },
        maxCandidates: { type: 'integer', minimum: 1, maximum: 120 }
      }
    },
    execute: async (args, ctx) => {
      const kind = (['verse_opening', 'verse_ending', 'surah_ending'].includes(strArg(args, 'kind'))
        ? strArg(args, 'kind')
        : 'verse_opening') as 'verse_opening' | 'verse_ending' | 'surah_ending';
      const tokenLength = numArg(args, 'tokenLength', 2, 2, 5);
      const minOccurrences = numArg(args, 'minOccurrences', 3, 2, 100);
      const maxCandidates = numArg(args, 'maxCandidates', 60, 1, 120);
      const { batchId, candidates } = await scanPatternCandidates(ctx.db, kind, tokenLength, minOccurrences, maxCandidates);
      if (!batchId) throw new Error('No imported Quran batch found.');

      const labelAr = kind === 'verse_opening' ? 'بداية آية' : kind === 'surah_ending' ? 'خاتمة سورة' : 'خاتمة آية';
      const nowIso = new Date().toISOString();
      let created = 0;
      let updated = 0;
      let skipped = 0;

      await ctx.db.withTransaction(async (client) => {
        for (const cand of candidates) {
          const slug = slugifyPattern(kind, cand.patternNormalized, sha256Hex(`${kind}:${cand.patternNormalized}`));
          const existing = await client.query<{ id: string; review_status: string }>(
            'SELECT id, review_status FROM qke_pattern_collections WHERE slug = $1 LIMIT 1',
            [slug]
          );
          if (existing.rows[0] && ['approved', 'published'].includes(existing.rows[0].review_status)) {
            skipped++;
            continue;
          }
          const colId = existing.rows[0]?.id ?? newId();
          if (existing.rows[0]) {
            await client.query(
              'UPDATE qke_pattern_collections SET pattern_original = $1, token_count = $2, updated_at = $3 WHERE id = $4',
              [cand.patternOriginal, cand.tokenCount, nowIso, colId]
            );
            await client.query('DELETE FROM qke_pattern_collection_verses WHERE collection_id = $1', [colId]);
            updated++;
          } else {
            await client.query(
              `INSERT INTO qke_pattern_collections
               (id, slug, title_ar, title_en, description, collection_kind, matching_strategy,
                pattern_original, pattern_normalized, token_count, generation_method, generation_version,
                review_status, metadata, created_at, updated_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'mcp_scan','1.0','draft',$11,$12,$12)`,
              [
                colId,
                slug,
                `${labelAr}: ${cand.patternOriginal}`,
                `${kind.replace('_', ' ')}: ${cand.patternNormalized}`,
                `Deterministic MCP scan over batch ${batchId}.`,
                kind,
                cand.matchingStrategy,
                cand.patternOriginal,
                cand.patternNormalized,
                cand.tokenCount,
                JSON.stringify({ batchId, occurrences: cand.matches.length }),
                nowIso
              ]
            );
            created++;
          }
          for (let i = 0; i < cand.matches.length; i++) {
            const m = cand.matches[i]!;
            await client.query(
              `INSERT INTO qke_pattern_collection_verses
               (collection_id, import_batch_id, source_record_key, surah_number, ayah_number, match_excerpt, match_metadata, position)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [colId, m.importBatchId, m.sourceRecordKey, m.surahNumber, m.ayahNumber, m.excerpt, '{}', i + 1]
            );
          }
        }
      });

      return {
        text: `Pattern scan complete: created ${created}, updated ${updated}, skipped ${skipped} published.`,
        data: { batchId, kind, created, updated, skipped }
      };
    }
  },
  {
    name: 'collections_create',
    title: 'Create Pattern Collection',
    titleAr: 'إنشاء مجموعة أنماط مخصصة',
    description: 'Create a custom pattern collection strictly matched against real imported Quran verses (rejects 0 matches).',
    domain: 'collections',
    requiredScope: 'collections:write',
    inputSchema: {
      type: 'object',
      properties: {
        titleAr: { type: 'string' },
        titleEn: { type: 'string' },
        description: { type: 'string' },
        pattern: { type: 'string' },
        matchingStrategy: { type: 'string', enum: ['prefix', 'suffix', 'contains'] }
      },
      required: ['titleAr', 'pattern']
    },
    execute: async (args, ctx) => {
      const titleAr = strArg(args, 'titleAr');
      const pattern = strArg(args, 'pattern');
      const strategy = ['prefix', 'suffix', 'contains'].includes(strArg(args, 'matchingStrategy'))
        ? strArg(args, 'matchingStrategy')
        : 'contains';
      if (!titleAr || !pattern) throw new Error('titleAr and pattern are required.');

      const batchId = await getLatestImportBatchId(ctx.db);
      if (!batchId) throw new Error('No imported Quran batch found.');
      const patNorm = normalizeArabic(pattern);
      const versesRes = await ctx.db.query<{
        import_batch_id: string;
        source_record_key: string;
        surah_number: number;
        ayah_number: number;
        text_original: string;
        normalized_text: string;
      }>(
        'SELECT import_batch_id, source_record_key, surah_number, ayah_number, text_original, normalized_text FROM qke_search_verse_documents WHERE import_batch_id = $1 ORDER BY surah_number, ayah_number',
        [batchId]
      );
      const matches = versesRes.rows.filter((r) => {
        const hay = r.normalized_text || normalizeArabic(r.text_original);
        if (strategy === 'prefix') return hay.startsWith(patNorm);
        if (strategy === 'suffix') return hay.endsWith(patNorm);
        return hay.includes(patNorm);
      });
      if (matches.length === 0) {
        throw new Error(`No imported verses matched pattern "${pattern}" with strategy "${strategy}".`);
      }

      const id = newId();
      const slug = slugifyPattern('custom', patNorm, sha256Hex(`${titleAr}:${patNorm}:${id}`));
      const nowIso = new Date().toISOString();
      await ctx.db.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO qke_pattern_collections
           (id, slug, title_ar, title_en, description, collection_kind, matching_strategy,
            pattern_original, pattern_normalized, token_count, generation_method, generation_version,
            review_status, metadata, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'custom',$6,$7,$8,$9,'manual','1.0','draft',$10,$11,$11)`,
          [
            id,
            slug,
            titleAr.slice(0, 160),
            strArg(args, 'titleEn').slice(0, 160) || null,
            strArg(args, 'description').slice(0, 1000) || null,
            strategy,
            pattern,
            patNorm,
            tokenizeNormalizedWords(patNorm).length,
            JSON.stringify({ createdBy: ctx.principal.email, batchId }),
            nowIso
          ]
        );
        for (let i = 0; i < matches.length; i++) {
          const m = matches[i]!;
          await client.query(
            `INSERT INTO qke_pattern_collection_verses
             (collection_id, import_batch_id, source_record_key, surah_number, ayah_number, match_excerpt, match_metadata, position)
             VALUES ($1,$2,$3,$4,$5,$6,'{}',$7)`,
            [id, m.import_batch_id, m.source_record_key, m.surah_number, m.ayah_number, pattern, i + 1]
          );
        }
      });
      return {
        text: `Created draft collection "${titleAr}" with ${matches.length} matched verse(s).`,
        data: { id, slug, verseCount: matches.length, status: 'draft' }
      };
    }
  },
  {
    name: 'collections_update',
    title: 'Update Pattern Collection Metadata',
    titleAr: 'تعديل وتحسين وصف مجموعة الأنماط',
    description: 'Edit or enhance Arabic/English titles and scholarly description of an existing collection.',
    domain: 'collections',
    requiredScope: 'collections:write',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        titleAr: { type: 'string' },
        titleEn: { type: 'string' },
        description: { type: 'string' }
      },
      required: ['id']
    },
    execute: async (args, ctx) => {
      const id = strArg(args, 'id');
      const existing = await ctx.db.query<Record<string, unknown>>(
        'SELECT id, title_ar, title_en, description FROM qke_pattern_collections WHERE id = $1 OR slug = $1 LIMIT 1',
        [id]
      );
      const row = existing.rows[0];
      if (!row) throw new Error('Collection not found.');
      const nextTitleAr = strArg(args, 'titleAr') || String(row.title_ar);
      const nextTitleEn = args.titleEn !== undefined ? strArg(args, 'titleEn') || null : row.title_en;
      const nextDesc = args.description !== undefined ? strArg(args, 'description') || null : row.description;
      await ctx.db.query(
        'UPDATE qke_pattern_collections SET title_ar = $1, title_en = $2, description = $3, updated_at = $4 WHERE id = $5',
        [nextTitleAr, nextTitleEn, nextDesc, new Date().toISOString(), row.id]
      );
      return {
        text: `Updated collection "${nextTitleAr}".`,
        data: { id: row.id, titleAr: nextTitleAr, titleEn: nextTitleEn, description: nextDesc }
      };
    }
  },
  {
    name: 'collections_set_status',
    title: 'Publish/Reject/Retire Pattern Collection',
    titleAr: 'نشر أو رفض أو تعطيل مجموعة أنماط',
    description: 'Change review status of a pattern collection (requires confirmation).',
    domain: 'collections',
    requiredScope: 'collections:admin',
    defaultRequiresConfirmation: true,
    outputTemplate: WIDGET_URIS.adminConsole,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        reviewStatus: { type: 'string', enum: ['draft', 'under_review', 'approved', 'published', 'rejected', 'retired'] }
      },
      required: ['id', 'reviewStatus']
    },
    buildPreview: async (args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        'SELECT id, title_ar, review_status FROM qke_pattern_collections WHERE id = $1 OR slug = $1 LIMIT 1',
        [strArg(args, 'id')]
      );
      const row = res.rows[0];
      if (!row) throw new Error('Collection not found.');
      return {
        summary: `Change status of "${String(row.title_ar)}" from ${String(row.review_status)} to ${strArg(args, 'reviewStatus')}.`,
        before: { id: row.id, reviewStatus: row.review_status },
        after: { id: row.id, reviewStatus: strArg(args, 'reviewStatus') }
      };
    },
    execute: async (args, ctx) => {
      const nextStatus = strArg(args, 'reviewStatus');
      const allowed = ['draft', 'under_review', 'approved', 'published', 'rejected', 'retired'];
      if (!allowed.includes(nextStatus)) throw new Error('Invalid reviewStatus.');
      const res = await ctx.db.query<Record<string, unknown>>(
        'SELECT id, title_ar, review_status FROM qke_pattern_collections WHERE id = $1 OR slug = $1 LIMIT 1',
        [strArg(args, 'id')]
      );
      const row = res.rows[0];
      if (!row) throw new Error('Collection not found.');
      await ctx.db.query(
        'UPDATE qke_pattern_collections SET review_status = $1, updated_at = $2 WHERE id = $3',
        [nextStatus, new Date().toISOString(), row.id]
      );
      return {
        text: `Collection "${String(row.title_ar)}" status updated to ${nextStatus}.`,
        data: { id: row.id, previousStatus: row.review_status, reviewStatus: nextStatus }
      };
    }
  },
  {
    name: 'collections_delete',
    title: 'Delete Pattern Collection',
    titleAr: 'حذف مجموعة أنماط',
    description: 'Permanently delete a pattern collection and its verse links (requires confirmation).',
    domain: 'collections',
    requiredScope: 'collections:admin',
    defaultRequiresConfirmation: true,
    destructive: true,
    outputTemplate: WIDGET_URIS.adminConsole,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    },
    buildPreview: async (args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        'SELECT id, slug, title_ar, review_status FROM qke_pattern_collections WHERE id = $1 OR slug = $1 LIMIT 1',
        [strArg(args, 'id')]
      );
      const row = res.rows[0];
      if (!row) throw new Error('Collection not found.');
      return {
        summary: `Permanently delete pattern collection "${String(row.title_ar)}" (${String(row.slug)}).`,
        before: row,
        after: null,
        warnings: ['This permanently deletes the collection and its verse associations.']
      };
    },
    execute: async (args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        'SELECT id, title_ar FROM qke_pattern_collections WHERE id = $1 OR slug = $1 LIMIT 1',
        [strArg(args, 'id')]
      );
      const row = res.rows[0];
      if (!row) throw new Error('Collection not found.');
      await ctx.db.query('DELETE FROM qke_pattern_collections WHERE id = $1', [row.id]);
      return {
        text: `Deleted collection "${String(row.title_ar)}".`,
        data: { deleted: true, id: row.id }
      };
    }
  },

  // ── Domain 4: Morphology & License Governance ──────────────────────────────
  {
    name: 'morphology_review_queue',
    title: 'Morphology Review Queue',
    titleAr: 'قائمة مراجعة التحليل الصرفي',
    description: 'List morphology analyses filtered by review status for collaborative review.',
    domain: 'morphology',
    requiredScope: 'morphology:read',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'unreviewed', 'suggested', 'reviewed', 'rejected'] },
        limit: { type: 'integer', minimum: 1, maximum: 50 }
      }
    },
    execute: async (args, ctx) => {
      const status = strArg(args, 'status');
      const limit = numArg(args, 'limit', 25, 1, 50);
      const params: unknown[] = [];
      let where = '';
      if (status && status !== 'all') {
        params.push(status);
        where = 'WHERE wa.review_status = $1';
      }
      params.push(limit);
      const res = await ctx.db.query<Record<string, unknown>>(
        `SELECT wa.id, wa.review_status, wa.part_of_speech, wa.confidence, wa.reviewed_by, wa.reviewed_at,
                o.source_text, o.position, v.surah_number, v.ayah_number,
                r.root_text, l.lemma_text, d.dataset_key, d.license_status
         FROM word_analyses wa
         JOIN quran_word_occurrences o ON o.id = wa.word_occurrence_id
         JOIN quran_verses v ON v.id = o.verse_id
         LEFT JOIN roots r ON r.id = wa.root_id
         LEFT JOIN lemmas l ON l.id = wa.lemma_id
         LEFT JOIN qke_morphology_source_datasets d ON d.id = wa.source_dataset_id
         ${where}
         ORDER BY v.surah_number, v.ayah_number, o.position
         LIMIT $${params.length}`,
        params
      );
      return {
        text: `Returned ${res.rowCount} morphology queue item(s).`,
        data: { items: res.rows, count: res.rowCount }
      };
    }
  },
  {
    name: 'morphology_analysis_history',
    title: 'Morphology Analysis Audit History',
    titleAr: 'سجل مراجعة تحليل صرفي',
    description: 'Inspect immutable decision events for a specific morphology word analysis.',
    domain: 'morphology',
    requiredScope: 'morphology:read',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: { analysisId: { type: 'string' } },
      required: ['analysisId']
    },
    execute: async (args, ctx) => {
      const id = strArg(args, 'analysisId');
      const res = await ctx.db.query<Record<string, unknown>>(
        `SELECT id, previous_status, new_status, reviewer_label, rationale, created_at
         FROM qke_morphology_review_events
         WHERE analysis_id = $1
         ORDER BY created_at DESC`,
        [id]
      );
      return {
        text: `Found ${res.rowCount} review event(s) for analysis ${id}.`,
        data: { analysisId: id, events: res.rows }
      };
    }
  },
  {
    name: 'morphology_submit_decision',
    title: 'Decide Morphology Analysis',
    titleAr: 'اعتماد أو رفض تحليل صرفي',
    description: 'Approve (reviewed) or reject a morphology analysis with mandatory rationale (requires confirmation).',
    domain: 'morphology',
    requiredScope: 'morphology:decide',
    defaultRequiresConfirmation: true,
    outputTemplate: WIDGET_URIS.adminConsole,
    inputSchema: {
      type: 'object',
      properties: {
        analysisId: { type: 'string' },
        decision: { type: 'string', enum: ['reviewed', 'rejected'] },
        rationale: { type: 'string', minLength: 5 }
      },
      required: ['analysisId', 'decision', 'rationale']
    },
    buildPreview: async (args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        'SELECT id, review_status, part_of_speech FROM word_analyses WHERE id = $1 LIMIT 1',
        [strArg(args, 'analysisId')]
      );
      const row = res.rows[0];
      if (!row) throw new Error('Word analysis not found.');
      return {
        summary: `Record morphology decision "${strArg(args, 'decision')}" on analysis ${String(row.id)}.`,
        before: row,
        after: { id: row.id, review_status: strArg(args, 'decision'), rationale: strArg(args, 'rationale') }
      };
    },
    execute: async (args, ctx) => {
      const analysisId = strArg(args, 'analysisId');
      const decision = strArg(args, 'decision');
      const rationale = strArg(args, 'rationale');
      if (!['reviewed', 'rejected'].includes(decision) || rationale.length < 5) {
        throw new Error('Decision must be reviewed/rejected with rationale (>= 5 chars).');
      }
      const nowIso = new Date().toISOString();
      await ctx.db.withTransaction(async (client) => {
        const res = await client.query<{ id: string; review_status: string }>(
          'SELECT id, review_status FROM word_analyses WHERE id = $1 LIMIT 1',
          [analysisId]
        );
        const existing = res.rows[0];
        if (!existing) throw new Error('Word analysis not found.');
        await client.query(
          `UPDATE word_analyses
           SET review_status = $1, reviewed_at = $2, reviewed_by = $3, review_rationale = $4
           WHERE id = $5`,
          [decision, nowIso, ctx.principal.displayName, rationale.slice(0, 1000), analysisId]
        );
        await client.query(
          `INSERT INTO qke_morphology_review_events
           (id, analysis_id, previous_status, new_status, reviewer_user_id, reviewer_label, rationale, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            newId(),
            analysisId,
            existing.review_status,
            decision,
            ctx.principal.userId,
            ctx.principal.displayName,
            rationale.slice(0, 1000),
            nowIso
          ]
        );
      });
      return {
        text: `Recorded morphology decision "${decision}" for ${analysisId}.`,
        data: { analysisId, decision, rationale, reviewedAt: nowIso }
      };
    }
  },
  {
    name: 'licenses_list',
    title: 'List Source Dataset Licenses',
    titleAr: 'عرض تراخيص المصادر الصرفية',
    description: 'List morphology source datasets and their license governance status.',
    domain: 'morphology',
    requiredScope: 'license:review',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: async (_args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        `SELECT d.id, d.dataset_key, d.dataset_version, d.license_status,
                d.commercial_use_allowed, d.redistribution_allowed, d.terms_url,
                d.license_reviewed_at, d.license_reviewed_by, s.title AS source_title
         FROM qke_morphology_source_datasets d
         LEFT JOIN sources s ON s.id = d.source_id
         ORDER BY d.created_at DESC`
      );
      return {
        text: `Found ${res.rowCount} morphology dataset license record(s).`,
        data: { datasets: res.rows }
      };
    }
  },
  {
    name: 'licenses_submit_decision',
    title: 'Decide Dataset License Status',
    titleAr: 'قرار ترخيص مصدر صرفي',
    description: 'Approve, restrict, or reject a morphology source dataset license with required HTTPS terms URL and rationale (requires confirmation).',
    domain: 'morphology',
    requiredScope: 'license:review',
    defaultRequiresConfirmation: true,
    outputTemplate: WIDGET_URIS.adminConsole,
    inputSchema: {
      type: 'object',
      properties: {
        datasetId: { type: 'string' },
        status: { type: 'string', enum: ['approved', 'restricted', 'rejected'] },
        commercialUseAllowed: { type: 'boolean' },
        redistributionAllowed: { type: 'boolean' },
        termsUrl: { type: 'string' },
        termsSnapshot: { type: 'string' },
        rationale: { type: 'string', minLength: 5 }
      },
      required: ['datasetId', 'status', 'termsUrl', 'termsSnapshot', 'rationale']
    },
    buildPreview: async (args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        'SELECT id, dataset_key, license_status FROM qke_morphology_source_datasets WHERE id = $1 LIMIT 1',
        [strArg(args, 'datasetId')]
      );
      const row = res.rows[0];
      if (!row) throw new Error('Dataset not found.');
      return {
        summary: `Set license status of "${String(row.dataset_key)}" to ${strArg(args, 'status')}.`,
        before: row,
        after: { status: strArg(args, 'status'), termsUrl: strArg(args, 'termsUrl') }
      };
    },
    execute: async (args, ctx) => {
      const datasetId = strArg(args, 'datasetId');
      const status = strArg(args, 'status');
      const termsUrl = strArg(args, 'termsUrl');
      const termsSnapshot = strArg(args, 'termsSnapshot');
      const rationale = strArg(args, 'rationale');
      if (!['approved', 'restricted', 'rejected'].includes(status)) throw new Error('Invalid status.');
      if (!/^https:\/\//i.test(termsUrl)) throw new Error('termsUrl must use https://');
      const commercial = args.commercialUseAllowed === true;
      const redistribution = args.redistributionAllowed === true;
      const nowIso = new Date().toISOString();

      await ctx.db.withTransaction(async (client) => {
        const res = await client.query<{ id: string; license_status: string }>(
          'SELECT id, license_status FROM qke_morphology_source_datasets WHERE id = $1 LIMIT 1',
          [datasetId]
        );
        const existing = res.rows[0];
        if (!existing) throw new Error('Dataset not found.');
        await client.query(
          `UPDATE qke_morphology_source_datasets
           SET license_status = $1, commercial_use_allowed = $2, redistribution_allowed = $3,
               license_reviewed_at = $4, license_reviewed_by = $5, license_reviewed_by_user_id = $6,
               license_review_rationale = $7, terms_url = $8, terms_snapshot = $9
           WHERE id = $10`,
          [
            status,
            commercial ? 1 : 0,
            redistribution ? 1 : 0,
            nowIso,
            ctx.principal.displayName,
            ctx.principal.userId,
            rationale.slice(0, 1000),
            termsUrl,
            termsSnapshot.slice(0, 4000),
            datasetId
          ]
        );
        await client.query(
          `INSERT INTO qke_morphology_license_events
           (id, dataset_id, previous_status, new_status, commercial_use_allowed, redistribution_allowed,
            terms_url, terms_snapshot, reviewer_user_id, reviewer_label, rationale, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            newId(),
            datasetId,
            existing.license_status,
            status,
            commercial ? 1 : 0,
            redistribution ? 1 : 0,
            termsUrl,
            termsSnapshot.slice(0, 4000),
            ctx.principal.userId,
            ctx.principal.displayName,
            rationale.slice(0, 1000),
            nowIso
          ]
        );
      });
      return {
        text: `Updated license status for dataset ${datasetId} to ${status}.`,
        data: { datasetId, status, reviewedAt: nowIso }
      };
    }
  },

  // ── Domain 5: Personal Reading Bookmarks ───────────────────────────────────
  {
    name: 'bookmarks_list',
    title: 'List Reading Bookmarks',
    titleAr: 'عرض الإشارات المرجعية',
    description: 'List personal reading bookmarks saved by the authenticated user.',
    domain: 'bookmarks',
    requiredScope: 'bookmarks:read',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: async (_args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        `SELECT id, surah_number, ayah_number, note, created_at
         FROM qke_reading_bookmarks
         WHERE user_id = $1
         ORDER BY surah_number, ayah_number`,
        [ctx.principal.userId]
      );
      return {
        text: `You have ${res.rowCount} saved bookmark(s).`,
        data: { bookmarks: res.rows }
      };
    }
  },
  {
    name: 'bookmarks_upsert',
    title: 'Add or Update Bookmark',
    titleAr: 'إضافة أو تحديث إشارة مرجعية',
    description: 'Save or update a personal reading bookmark note for a specific surah:ayah.',
    domain: 'bookmarks',
    requiredScope: 'bookmarks:write',
    inputSchema: {
      type: 'object',
      properties: {
        surah: { type: 'integer', minimum: 1, maximum: 114 },
        ayah: { type: 'integer', minimum: 1 },
        note: { type: 'string', maxLength: 500 }
      },
      required: ['surah', 'ayah']
    },
    execute: async (args, ctx) => {
      if (ctx.principal.userId.startsWith('client:')) {
        throw new Error('Bookmarks require a user-bound authentication session.');
      }
      const surahNum = numArg(args, 'surah', 1, 1, 114);
      const surah = findSurah(surahNum)!;
      const ayah = numArg(args, 'ayah', 1, 1, surah.ayahs);
      const note = strArg(args, 'note').slice(0, 500) || null;
      const existing = await ctx.db.query<{ id: string }>(
        'SELECT id FROM qke_reading_bookmarks WHERE user_id = $1 AND surah_number = $2 AND ayah_number = $3 LIMIT 1',
        [ctx.principal.userId, surahNum, ayah]
      );
      if (existing.rows[0]) {
        await ctx.db.query('UPDATE qke_reading_bookmarks SET note = $1 WHERE id = $2', [note, existing.rows[0].id]);
        return {
          text: `Updated bookmark ${surahNum}:${ayah}.`,
          data: { id: existing.rows[0].id, surah: surahNum, ayah, note, updated: true }
        };
      }
      const id = newId();
      await ctx.db.query(
        'INSERT INTO qke_reading_bookmarks (id, user_id, surah_number, ayah_number, note, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, ctx.principal.userId, surahNum, ayah, note, new Date().toISOString()]
      );
      return {
        text: `Saved bookmark ${surahNum}:${ayah}.`,
        data: { id, surah: surahNum, ayah, note, updated: false }
      };
    }
  },
  {
    name: 'bookmarks_delete',
    title: 'Delete Bookmark',
    titleAr: 'حذف إشارة مرجعية',
    description: 'Delete one of the authenticated user’s personal reading bookmarks.',
    domain: 'bookmarks',
    requiredScope: 'bookmarks:write',
    inputSchema: {
      type: 'object',
      properties: {
        surah: { type: 'integer', minimum: 1, maximum: 114 },
        ayah: { type: 'integer', minimum: 1 }
      },
      required: ['surah', 'ayah']
    },
    execute: async (args, ctx) => {
      const surah = numArg(args, 'surah', 1, 1, 114);
      const ayah = numArg(args, 'ayah', 1, 1, 286);
      const res = await ctx.db.query(
        'DELETE FROM qke_reading_bookmarks WHERE user_id = $1 AND surah_number = $2 AND ayah_number = $3',
        [ctx.principal.userId, surah, ayah]
      );
      return {
        text: res.rowCount > 0 ? `Deleted bookmark ${surah}:${ayah}.` : `No bookmark found at ${surah}:${ayah}.`,
        data: { deleted: res.rowCount > 0, surah, ayah }
      };
    }
  },

  // ── Domain 6: Data Imports & Corpus Operations ─────────────────────────────
  {
    name: 'imports_list_batches',
    title: 'List Import Batches',
    titleAr: 'عرض دفعات الاستيراد',
    description: 'Inspect history, filenames, SHA-256 checksums, and statuses of Quran import batches.',
    domain: 'imports',
    requiredScope: 'quran:import',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: async (_args, ctx) => {
      const res = await ctx.db.query<Record<string, unknown>>(
        `SELECT id, source_filename, source_sha256, importer_version, status, created_at, completed_at
         FROM import_batches
         ORDER BY COALESCE(completed_at, created_at) DESC
         LIMIT 50`
      );
      return {
        text: `Found ${res.rowCount} import batch record(s).`,
        data: { batches: res.rows }
      };
    }
  },
  {
    name: 'imports_validate_payload',
    title: 'Validate Quran Archive Payload',
    titleAr: 'التحقق من سلامة ملف قرآن',
    description: 'Validate a raw JSON string of Uthmani verses and compute its SHA-256 checksum without writing to the database.',
    domain: 'imports',
    requiredScope: 'quran:import',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        rawJson: { type: 'string' },
        expectedSha256: { type: 'string' }
      },
      required: ['rawJson']
    },
    execute: async (args) => {
      const rawJson = strArg(args, 'rawJson');
      if (!rawJson) throw new Error('rawJson is required.');
      const sha256 = hashSecret(rawJson);
      const plainSha = sha256Hex(rawJson);
      const expected = strArg(args, 'expectedSha256').toLowerCase();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        throw new Error('Payload is not valid JSON.');
      }
      const recordCount = Array.isArray(parsed)
        ? parsed.length
        : parsed && typeof parsed === 'object'
          ? Object.keys(parsed as Record<string, unknown>).length
          : 0;
      const checksumMatch = expected ? plainSha === expected : null;
      return {
        text: `Validated JSON (${recordCount} top-level entries), SHA-256=${plainSha}${checksumMatch === false ? ' [CHECKSUM MISMATCH]' : ''}.`,
        data: {
          validJson: true,
          recordCount,
          sha256: plainSha,
          checksumMatch,
          _metaRef: sha256.slice(0, 8)
        }
      };
    }
  },
  {
    name: 'imports_reindex_search',
    title: 'Reindex Search Projections',
    titleAr: 'إعادة فهرسة البحث القرآني',
    description: 'Rebuild normalized search verse and word projections from canonical imported tables (requires confirmation).',
    domain: 'imports',
    requiredScope: 'quran:import',
    defaultRequiresConfirmation: true,
    outputTemplate: WIDGET_URIS.adminConsole,
    inputSchema: { type: 'object', properties: {} },
    buildPreview: async (_args, ctx) => {
      const batchId = await getLatestImportBatchId(ctx.db);
      const verses = await ctx.db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM quran_verses');
      const words = await ctx.db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM quran_word_occurrences');
      return {
        summary: `Refresh normalized search text across canonical corpus (${Number(verses.rows[0]?.c ?? 0)} verses, ${Number(words.rows[0]?.c ?? 0)} words).`,
        before: { latestBatchId: batchId },
        after: { action: 'recompute_normalized_text' }
      };
    },
    execute: async (_args, ctx) => {
      let updatedVerses = 0;
      let updatedWords = 0;
      await ctx.db.withTransaction(async (client) => {
        const vRes = await client.query<{ import_batch_id: string; source_record_key: string; text_original: string }>(
          'SELECT import_batch_id, source_record_key, text_original FROM qke_search_verse_documents'
        );
        for (const v of vRes.rows) {
          await client.query(
            'UPDATE qke_search_verse_documents SET normalized_text = $1 WHERE import_batch_id = $2 AND source_record_key = $3',
            [normalizeArabic(v.text_original), v.import_batch_id, v.source_record_key]
          );
          updatedVerses++;
        }
        const wRes = await client.query<{ import_batch_id: string; source_record_key: string; text_original: string }>(
          'SELECT import_batch_id, source_record_key, text_original FROM qke_search_word_documents'
        );
        for (const w of wRes.rows) {
          await client.query(
            'UPDATE qke_search_word_documents SET normalized_text = $1 WHERE import_batch_id = $2 AND source_record_key = $3',
            [normalizeArabic(w.text_original), w.import_batch_id, w.source_record_key]
          );
          updatedWords++;
        }
      });
      return {
        text: `Reindexed ${updatedVerses} verse document(s) and ${updatedWords} word document(s).`,
        data: { updatedVerses, updatedWords }
      };
    }
  }
];

export type ToolContextAlias = McpToolContext;
