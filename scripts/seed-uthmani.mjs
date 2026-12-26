#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { validateDatasets } from './validate-datasets.mjs';
import { indexSearchProjection } from './index-search-projection.mjs';

const { Pool } = pg;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_PATH = path.join(ROOT, 'resources', 'uthmani-manifest.json');
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

function loadSource() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const versesRaw = fs.readFileSync(path.join(ROOT, manifest.verseFile));
  const versesSha256 = hash(versesRaw);
  if (versesSha256 !== manifest.sourceChecksums.versesSha256) {
    throw new Error('Verse source checksum does not match resources/uthmani-manifest.json.');
  }

  const surahs = JSON.parse(fs.readFileSync(path.join(ROOT, manifest.surahMetadataFile), 'utf8'));
  if (
    !Array.isArray(surahs) ||
    surahs.length !== manifest.expectedCounts.surahs ||
    surahs.some((row, index) => row.number !== index + 1 || !row.nameAr || !row.nameEn || !row.ayahCount)
  ) {
    throw new Error('The static 114-surah metadata is incomplete or out of order.');
  }

  const wordDir = path.join(ROOT, manifest.wordDirectory);
  const shardNames = fs.readdirSync(wordDir)
    .filter((name) => /^part-\d+\.json$/.test(name))
    .sort((a, b) => a.localeCompare(b));
  if (shardNames.length !== 10) throw new Error(`Expected 10 word JSON shards; found ${shardNames.length}.`);

  const words = {};
  const shardHasher = crypto.createHash('sha256');
  for (const name of shardNames) {
    const bytes = fs.readFileSync(path.join(wordDir, name));
    shardHasher.update(name).update('\0').update(bytes).update('\0');
    const shard = JSON.parse(bytes.toString('utf8'));
    for (const [key, row] of Object.entries(shard)) {
      if (Object.hasOwn(words, key)) throw new Error(`Duplicate word source key across shards: ${key}`);
      words[key] = row;
    }
  }

  const shardsSha256 = shardHasher.digest('hex');
  const verses = JSON.parse(versesRaw.toString('utf8'));
  const verseCountsBySurah = new Array(115).fill(0);
  for (const key of Object.keys(verses)) {
    const surahNumber = Number(key.split(':')[0]);
    if (Number.isInteger(surahNumber) && surahNumber >= 1 && surahNumber <= 114) {
      verseCountsBySurah[surahNumber] += 1;
    }
  }
  for (const surah of surahs) {
    if (verseCountsBySurah[surah.number] !== surah.ayahCount) {
      throw new Error(`Verse count mismatch for surah ${surah.number}: source has ${verseCountsBySurah[surah.number]}, metadata expects ${surah.ayahCount}.`);
    }
  }
  const validation = validateDatasets(verses, words);
  if (!validation.ok) throw new Error('Uthmani source validation failed: ' + validation.errors.slice(0, 5).join('; '));

  const expected = manifest.expectedCounts;
  const summary = validation.summary;
  const actualCounts = {
    verses: summary.verseRecords,
    words: summary.wordRecords,
    surahs: summary.distinctSurahs,
    numericOnlyWords: summary.numericOnlyWordRecords,
    markerPrefixWords: summary.markerPrefixRecords
  };
  for (const [key, actual] of Object.entries(actualCounts)) {
    if (actual !== expected[key]) throw new Error(`Unexpected ${key} count: ${actual}; expected ${expected[key]}.`);
  }
  if (summary.nonContiguousVerses !== 0 || summary.missingWordVerses !== 0) {
    throw new Error('Word positions or verse coverage validation failed.');
  }

  const combinedSha256 = hash([
    versesSha256,
    manifest.sourceChecksums.wordsSha256,
    shardsSha256
  ].join(':'));

  return {
    manifest, surahs, verses, words, validation, versesSha256,
    wordsSha256: manifest.sourceChecksums.wordsSha256,
    shardsSha256, combinedSha256
  };
}

async function insertRows(client, table, columns, rows, batchSize = 500) {
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize);
    const values = [];
    const tuples = batch.map((row) => {
      const start = values.length;
      values.push(...row);
      return '(' + row.map((_, index) => '$' + (start + index + 1)).join(',') + ')';
    });
    await client.query(
      `INSERT INTO ${table} (${columns.join(',')}) VALUES ${tuples.join(',')} ON CONFLICT DO NOTHING`,
      values
    );
  }
}

async function verifyCanonicalRows(client, source, batchId, editionId) {
  const [verseTextCount, wordOccurrenceCount] = await Promise.all([
    client.query('SELECT COUNT(*)::int AS count FROM quran_verse_texts WHERE edition_id=$1', [editionId]),
    client.query('SELECT COUNT(*)::int AS count FROM quran_word_occurrences WHERE edition_id=$1 AND import_batch_id=$2', [editionId, batchId])
  ]);
  if (
    Number(verseTextCount.rows[0].count) !== source.validation.summary.verseRecords ||
    Number(wordOccurrenceCount.rows[0].count) !== source.validation.summary.wordRecords
  ) {
    throw new Error('Canonical verse/word rows do not match the immutable seed manifest.');
  }
}

export async function seedUthmani({ databaseUrl = process.env.DATABASE_URL } = {}) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const source = loadSource();
  const pool = new Pool({ connectionString: databaseUrl, max: 3, application_name: 'qke-uthmani-seeder' });
  let batchId;
  let editionId;
  let idempotentReplay = false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('qke:uthmani-supplied-v1'))");

    const existing = await client.query(
      'SELECT import_batch_id, edition_id, verses_source_sha256, words_source_sha256, shards_sha256, verse_record_count, word_record_count FROM qke_uthmani_seed_manifest WHERE dataset_key=$1 FOR UPDATE',
      [source.manifest.datasetKey]
    );

    if (existing.rowCount) {
      const row = existing.rows[0];
      if (
        row.verses_source_sha256.trim() !== source.versesSha256 ||
        row.words_source_sha256.trim() !== source.wordsSha256 ||
        row.shards_sha256.trim() !== source.shardsSha256 ||
        Number(row.verse_record_count) !== source.validation.summary.verseRecords ||
        Number(row.word_record_count) !== source.validation.summary.wordRecords
      ) {
        throw new Error('An existing Uthmani seed manifest conflicts with repository resources. Refusing to overwrite immutable data.');
      }
      batchId = row.import_batch_id;
      editionId = row.edition_id;
      const [verseCount, wordCount] = await Promise.all([
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_verse_records WHERE import_batch_id=$1', [batchId]),
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_word_records WHERE import_batch_id=$1', [batchId])
      ]);
      if (
        Number(verseCount.rows[0].count) !== source.validation.summary.verseRecords ||
        Number(wordCount.rows[0].count) !== source.validation.summary.wordRecords
      ) {
        throw new Error('Existing immutable staging rows do not match the manifest.');
      }
      await verifyCanonicalRows(client, source, batchId, editionId);
      idempotentReplay = true;
    } else {
      const priorBatch = await client.query('SELECT id FROM import_batches WHERE source_sha256=$1 LIMIT 1', [source.combinedSha256]);
      if (priorBatch.rowCount) {
        throw new Error('A matching import batch exists without an immutable seed manifest. Manual reconciliation is required.');
      }

      const sourceRow = await client.query(
        `INSERT INTO sources (title, source_type, license_identifier, metadata)
         VALUES ($1, 'quran_text_dataset', 'unknown_pending_review', $2::jsonb)
         RETURNING id`,
        [
          'Supplied Uthmani Quran text dataset',
          JSON.stringify({
            datasetKey: source.manifest.datasetKey,
            sourceIdentityStatus: source.manifest.sourceIdentityStatus,
            licenseStatus: source.manifest.licenseStatus,
            sourceChecksums: source.manifest.sourceChecksums,
            shardSetSha256: source.shardsSha256
          })
        ]
      );
      const sourceId = sourceRow.rows[0].id;

      await insertRows(
        client,
        'quran_surahs',
        ['surah_number', 'name_ar', 'name_en', 'revelation_type', 'verse_count', 'metadata'],
        source.surahs.map((row) => [
          row.number, row.nameAr, row.nameEn,
          row.revelation === 'makkah' ? 'meccan' : 'medinan',
          row.ayahCount, JSON.stringify({ metadataSource: 'apps/web/src/lib/qke-surahs.ts' })
        ])
      );

      const surahRows = await client.query(
        'SELECT surah_number, name_ar, name_en, revelation_type, verse_count FROM quran_surahs WHERE surah_number BETWEEN 1 AND 114 ORDER BY surah_number'
      );
      if (surahRows.rowCount !== source.surahs.length) throw new Error('Database does not contain exactly 114 surah metadata rows.');
      for (const row of surahRows.rows) {
        const expected = source.surahs[Number(row.surah_number) - 1];
        const revelation = expected.revelation === 'makkah' ? 'meccan' : 'medinan';
        if (
          row.name_ar !== expected.nameAr ||
          row.name_en !== expected.nameEn ||
          row.revelation_type !== revelation ||
          Number(row.verse_count) !== expected.ayahCount
        ) {
          throw new Error(`Existing surah metadata conflicts at surah ${row.surah_number}.`);
        }
      }

      await client.query(
        `INSERT INTO quran_text_editions (source_id, edition_key, script_type, reading_name, is_primary_display)
         VALUES ($1,$2,'uthmani',NULL,false)
         ON CONFLICT (source_id, edition_key) DO NOTHING`,
        [sourceId, source.manifest.datasetKey]
      );
      const edition = await client.query(
        'SELECT id FROM quran_text_editions WHERE source_id=$1 AND edition_key=$2',
        [sourceId, source.manifest.datasetKey]
      );
      if (!edition.rowCount) throw new Error('Could not create the Uthmani text edition.');
      editionId = edition.rows[0].id;

      const batch = await client.query(
        `INSERT INTO import_batches (source_id, source_filename, source_sha256, importer_version, status, report)
         VALUES ($1, 'resources/uthmani.json + resources/uthmani-words/*.json', $2, 'qke-immutable-seed-1.0.0', 'validated', $3::jsonb)
         RETURNING id`,
        [
          sourceId,
          source.combinedSha256,
          JSON.stringify({
            datasetKey: source.manifest.datasetKey,
            sourceChecksums: source.manifest.sourceChecksums,
            shardSetSha256: source.shardsSha256,
            validation: source.validation
          })
        ]
      );
      batchId = batch.rows[0].id;

      const verseRows = Object.entries(source.verses).map(([key]) => {
        const [surah, ayah] = key.split(':').map(Number);
        return [crypto.randomUUID(), surah, ayah];
      });
      await insertRows(client, 'quran_verses', ['id', 'surah_number', 'ayah_number'], verseRows);

      const canonicalVerses = await client.query(
        'SELECT id, verse_key FROM quran_verses WHERE surah_number BETWEEN 1 AND 114'
      );
      const verseIdByKey = new Map(canonicalVerses.rows.map((row) => [row.verse_key, row.id]));
      for (const key of Object.keys(source.verses)) {
        if (!verseIdByKey.has(key)) throw new Error(`Canonical verse row missing for ${key}.`);
      }

      const verseTextRows = Object.entries(source.verses).map(([key, row]) => [
        verseIdByKey.get(key), editionId, row.text, key
      ]);
      await insertRows(
        client,
        'quran_verse_texts',
        ['verse_id', 'edition_id', 'text_original', 'source_record_key'],
        verseTextRows
      );

      const wordOccurrenceRows = Object.entries(source.words).map(([key, row]) => {
        const [surah, ayah, position] = key.split(':').map(Number);
        const verseId = verseIdByKey.get(`${surah}:${ayah}`);
        if (!verseId) throw new Error(`Canonical verse row missing for word ${key}.`);
        return [
          crypto.randomUUID(), verseId, editionId, position, key, row.id, row.text,
          'unclassified', `${source.manifest.datasetKey}:${key}`, batchId, JSON.stringify(row)
        ];
      });
      await insertRows(
        client,
        'quran_word_occurrences',
        ['id', 'verse_id', 'edition_id', 'position', 'source_record_key', 'source_record_id', 'source_text', 'token_kind', 'canonical_occurrence_key', 'import_batch_id', 'source_payload'],
        wordOccurrenceRows
      );

      const verseRowsForStage = Object.entries(source.verses).map(([key, row]) => {
        const [surah, ayah] = key.split(':').map(Number);
        return [batchId, key, row.id, surah, ayah, row.text, JSON.stringify(row)];
      });
      const wordRowsForStage = Object.entries(source.words).map(([key, row]) => {
        const [surah, ayah, position] = key.split(':').map(Number);
        return [batchId, key, row.id, surah, ayah, position, row.text, JSON.stringify(row)];
      });
      await insertRows(
        client,
        'qke_staging_verse_records',
        ['import_batch_id', 'source_record_key', 'source_record_id', 'surah_number', 'ayah_number', 'source_text', 'source_payload'],
        verseRowsForStage
      );
      await insertRows(
        client,
        'qke_staging_word_records',
        ['import_batch_id', 'source_record_key', 'source_record_id', 'surah_number', 'ayah_number', 'word_position', 'source_text', 'source_payload'],
        wordRowsForStage
      );

      const [stagedVerses, stagedWords] = await Promise.all([
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_verse_records WHERE import_batch_id=$1', [batchId]),
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_word_records WHERE import_batch_id=$1', [batchId])
      ]);
      if (
        Number(stagedVerses.rows[0].count) !== source.validation.summary.verseRecords ||
        Number(stagedWords.rows[0].count) !== source.validation.summary.wordRecords
      ) {
        throw new Error('Database staging row-count verification failed.');
      }
      await verifyCanonicalRows(client, source, batchId, editionId);

      await client.query(
        "UPDATE import_batches SET status='imported', completed_at=now() WHERE id=$1",
        [batchId]
      );
      await client.query(
        `INSERT INTO qke_uthmani_seed_manifest
          (dataset_key, import_batch_id, edition_id, verses_source_sha256, words_source_sha256, shards_sha256,
           verse_record_count, word_record_count, source_identity_status, license_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          source.manifest.datasetKey, batchId, editionId, source.versesSha256, source.wordsSha256,
          source.shardsSha256, source.validation.summary.verseRecords,
          source.validation.summary.wordRecords, source.manifest.sourceIdentityStatus,
          source.manifest.licenseStatus
        ]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }

  const projectionPool = new Pool({ connectionString: databaseUrl, max: 2, application_name: 'qke-uthmani-projection-check' });
  let indexed;
  try {
    const [verseProjection, wordProjection] = await Promise.all([
      projectionPool.query(
        "SELECT COUNT(*)::int AS count FROM qke_search_verse_documents WHERE import_batch_id=$1 AND normalization_version='qke-arabic-search-0.1.0'",
        [batchId]
      ),
      projectionPool.query(
        "SELECT COUNT(*)::int AS count FROM qke_search_word_documents WHERE import_batch_id=$1 AND normalization_version='qke-arabic-search-0.1.0'",
        [batchId]
      )
    ]);
    const verseDocuments = Number(verseProjection.rows[0].count);
    const wordDocuments = Number(wordProjection.rows[0].count);
    if (
      verseDocuments === source.validation.summary.verseRecords &&
      wordDocuments === source.validation.summary.wordRecords
    ) {
      indexed = { batchId, verseDocuments, wordDocuments, projectionAlreadyCurrent: true };
    }
  } finally {
    await projectionPool.end();
  }
  if (!indexed) indexed = await indexSearchProjection({ databaseUrl, batchId });
  if (
    Number(indexed.verseDocuments) !== source.validation.summary.verseRecords ||
    Number(indexed.wordDocuments) !== source.validation.summary.wordRecords
  ) {
    throw new Error('Search projection row-count verification failed.');
  }
  return {
    datasetKey: source.manifest.datasetKey,
    batchId,
    editionId,
    idempotentReplay,
    ...source.validation.summary,
    ...indexed,
    sourceChecksums: source.manifest.sourceChecksums,
    shardSetSha256: source.shardsSha256
  };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  seedUthmani()
    .then((result) => process.stdout.write(JSON.stringify(result, null, 2) + '\n'))
    .catch((error) => {
      process.stderr.write('[uthmani-seed] ' + (error instanceof Error ? error.message : String(error)) + '\n');
      process.exit(1);
    });
}
