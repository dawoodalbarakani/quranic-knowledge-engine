#!/usr/bin/env node
import pg from 'pg';
import crypto from 'node:crypto';
import { tokenizeArabic, normalizeArabic } from '../packages/normalization/src/arabic.mjs';

const { Pool } = pg;
const VERSE_SEARCH = 'quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip';
const VERSE_DISPLAY = 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip';
const slugify = (value) => 'pattern-' + crypto.createHash('sha1').update(value).digest('hex').slice(0, 16);

function alignedPatternTokens(searchText, displayText) {
  const tokens = tokenizeArabic(searchText, {
    normalizeAlef: true, normalizeYa: true, joinVocativeYa: true
  });
  // Split the display edition without Unicode normalization so original code points remain intact.
  const original = String(displayText ?? '').trim().split(/\\s+/u).filter(Boolean);
  // Keep "يا أيها" as one logical token while preserving its exact Uthmani spelling.
  if (tokens[0] === 'يايها' && original.length >= 2 &&
      normalizeArabic(original[0] + ' ' + original[1], {
        normalizeAlef: true, normalizeYa: true, joinVocativeYa: true
      }) === 'يايها') {
    original.splice(0, 2, original[0] + ' ' + original[1]);
  }
  return tokens.length === original.length ? { tokens, original } : null;
}

export function buildPatternHierarchy(rows, { maxTokens = 5, minOccurrences = 2, kindFilter = 'all' } = {}) {
  const groups = new Map();
  const add = (kind, strategy, tokens, originalTokens, row) => {
    const pattern = tokens.join(' ');
    const key = kind + '|' + pattern;
    if (!groups.has(key)) groups.set(key, {
      key, kind, strategy, pattern, originalPattern: originalTokens.join(' '),
      tokenCount: tokens.length, rows: []
    });
    groups.get(key).rows.push(row);
  };
  for (const row of rows) {
    const aligned = alignedPatternTokens(row.search_text, row.display_text);
    if (!aligned || !aligned.tokens.length) continue;
    const { tokens, original } = aligned;
    for (let n = 1; n <= Math.min(maxTokens, tokens.length); n += 1) {
      if (kindFilter === 'all' || kindFilter === 'verse_opening')
        add('verse_opening', 'prefix', tokens.slice(0, n), original.slice(0, n), row);
      if (kindFilter === 'all' || kindFilter === 'verse_ending')
        add('verse_ending', 'suffix', tokens.slice(-n), original.slice(-n), row);
    }
  }
  if (kindFilter === 'all' || kindFilter === 'surah_ending') {
    const lastBySurah = new Map();
    for (const row of rows) lastBySurah.set(Number(row.surah_number), row);
    for (const row of lastBySurah.values()) {
      const aligned = alignedPatternTokens(row.search_text, row.display_text);
      if (!aligned) continue;
      for (let n = 1; n <= Math.min(maxTokens, aligned.tokens.length); n += 1)
        add('surah_ending', 'suffix', aligned.tokens.slice(-n), aligned.original.slice(-n), row);
    }
  }
  const eligible = new Map([...groups.entries()].filter(([, g]) => g.rows.length >= minOccurrences));
  const ordered = [...eligible.values()].sort((a, b) =>
    a.tokenCount - b.tokenCount || a.kind.localeCompare(b.kind) || a.pattern.localeCompare(b.pattern));
  for (const group of ordered) {
    const tokens = group.pattern.split(' ');
    group.parentKey = tokens.length === 1 ? null : group.kind + '|' +
      (group.strategy === 'prefix' ? tokens.slice(0, -1).join(' ') : tokens.slice(1).join(' '));
    if (group.parentKey && !eligible.has(group.parentKey))
      throw new Error('Missing eligible parent pattern for ' + group.key);
  }
  return ordered;
}

export async function generatePatternCollections({
  databaseUrl = process.env.DATABASE_URL, maxTokens = 5, minOccurrences = 2, kindFilter = 'all'
} = {}) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['qke:hierarchical-pattern-generation']);
    const docs = await client.query(`SELECT s.dataset_key,s.record_key,s.surah_number,s.ayah_number,
        s.text_search AS search_text,d.text_original AS display_text
      FROM qke_qul_records s
      JOIN qke_qul_datasets sd ON sd.dataset_key=s.dataset_key
        AND sd.resource_path=$1 AND sd.imported=true
      JOIN qke_qul_records d ON d.record_kind='verse_text'
        AND d.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
          WHERE resource_path=$2 AND imported=true)
        AND d.surah_number=s.surah_number AND d.ayah_number=s.ayah_number
      WHERE s.record_kind='verse_text' AND s.text_search IS NOT NULL
      ORDER BY s.surah_number,s.ayah_number`, [VERSE_SEARCH, VERSE_DISPLAY]);
    if (!docs.rowCount) throw new Error('No approved QUL Uthmani Simple verses found.');
    const groups = buildPatternHierarchy(docs.rows, { maxTokens, minOccurrences, kindFilter });
    const ids = new Map();
    let collectionItems = 0;
    const activeSlugs = [];
    for (const group of groups) {
      const slug = slugify(group.key);
      const parentId = group.parentKey ? ids.get(group.parentKey) : null;
      if (group.parentKey && !parentId) throw new Error('Parent collection was not persisted: ' + group.parentKey);
      const inserted = await client.query(`INSERT INTO qke_pattern_collections
        (slug,title_ar,description,collection_kind,matching_strategy,pattern_original,
         pattern_normalized,token_count,generation_method,generation_version,review_status,
         parent_collection_id,metadata)
        VALUES ($1,$2,$3,$4,$5,$2,$6,$7,'qul_prefix_suffix_hierarchy','qke-patterns-0.2.0',
          'draft',$8,$9::jsonb)
        ON CONFLICT (slug) DO UPDATE SET
          title_ar=EXCLUDED.title_ar,pattern_original=EXCLUDED.pattern_original,
          pattern_normalized=EXCLUDED.pattern_normalized,token_count=EXCLUDED.token_count,
          parent_collection_id=EXCLUDED.parent_collection_id,metadata=EXCLUDED.metadata,
          review_status=CASE WHEN qke_pattern_collections.review_status IN ('draft','retired')
            THEN 'draft' ELSE qke_pattern_collections.review_status END,
          updated_at=now()
        RETURNING id`, [slug, group.originalPattern,
          'Generated hierarchical Quranic phrase pattern', group.kind, group.strategy,
          normalizeArabic(group.pattern, { normalizeAlef: true, normalizeYa: true }),
          group.tokenCount, parentId, JSON.stringify({ source: 'QUL',
            occurrenceCount: group.rows.length, parentPattern: group.parentKey, reviewRequired: true })]);
      const collectionId = inserted.rows[0].id;
      ids.set(group.key, collectionId);
      activeSlugs.push(slug);
      await client.query('DELETE FROM qke_pattern_collection_qul_verses WHERE collection_id=$1', [collectionId]);
      for (let offset = 0; offset < group.rows.length; offset += 500) {
        const chunk = group.rows.slice(offset, offset + 500);
        const params = [];
        const tuples = chunk.map((row, index) => {
          const placeholders = Array.from({ length: 8 }, (_, i) => {
            const value = [collectionId,row.dataset_key,row.record_key,row.surah_number,
              row.ayah_number,row.display_text,offset+index+1,
              JSON.stringify({ pattern: group.pattern, strategy: group.strategy })][i];
            params.push(value);
            return '$' + params.length + (i === 7 ? '::jsonb' : '');
          });
          return '(' + placeholders.join(',') + ')';
        });
        await client.query(`INSERT INTO qke_pattern_collection_qul_verses
          (collection_id,dataset_key,record_key,surah_number,ayah_number,match_excerpt,position,match_metadata)
          VALUES ${tuples.join(',')}`, params);
        collectionItems += chunk.length;
      }
    }
    const retired = await client.query(`UPDATE qke_pattern_collections
      SET review_status='retired',updated_at=now()
      WHERE generation_method='qul_prefix_suffix_hierarchy'
        AND review_status='draft' AND NOT (slug=ANY($1::text[]))`, [activeSlugs]);
    await client.query('COMMIT');
    return { source: 'QUL', verses: docs.rowCount, collections: groups.length,
      collectionItems, retiredStaleDrafts: retired.rowCount, maxTokens, minOccurrences,
      kindFilter, reviewStatus: 'draft' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  generatePatternCollections().then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(error.message); process.exit(1); });
}
