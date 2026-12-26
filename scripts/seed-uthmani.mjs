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
  const versesPath = path.join(ROOT, manifest.verseFile);
  const versesRaw = fs.readFileSync(versesPath);
  const versesSha256 = hash(versesRaw);
  if (versesSha256 !== manifest.sourceChecksums.versesSha256) {
    throw new Error('Verse source checksum does not match resources/uthmani-manifest.json.');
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
  const validation = validateDatasets(verses, words);
  if (!validation.ok) throw new Error('Uthmani source validation failed: ' + validation.errors.slice(0, 5).join('; '));

  const expected = manifest.expectedCounts;
  const summary = validation.summary;
  for (const key of ['verses', 'words', 'surahs', 'numericOnlyWords', 'markerPrefixWords']) {
    const actual = ({
      verses: summary.verseRecords,
      words: summary.wordRecords,
      surahs: summary.distinctSurahs,
      numericOnlyWords: summary.numericOnlyWordRecords,
      markerPrefixWords: summary.markerPrefixRecords
    })[key];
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
    manifest, verses, words, validation, versesSha256,
    wordsSha256: manifest.sourceChecksums.wordsSha256,
    shardsSha256, combinedSha256, versesPath, shardNames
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

export async function seedUthmani({ databaseUrl = process.env.DATABASE_URL } = {}) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const source = loadSource();
  const pool = new Pool({ connectionString: databaseUrl, max: 3, application_name: 'qke-uthmani-seeder' });
  let batchId;
  let idempotentReplay = false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT dataset_key, import_batch_id, verses_source_sha256, words_source_sha256, shards_sha256, verse_record_count, word_record_count FROM qke_uthmani_seed_manifest WHERE dataset_key=$1 FOR UPDATE',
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
        throw new Error('An existing Uthmani seed manifest conflicts with the repository resources. Refusing to overwrite immutable data.');
      }
      batchId = row.import_batch_id;
      const [verseCount, wordCount] = await Promise.all([
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_verse_records WHERE import_batch_id=$1', [batchId]),
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_word_records WHERE import_batch_id=$1', [batchId])
      ]);
      if (
        Number(verseCount.rows[0].count) !== source.validation.summary.verseRecords ||
        Number(wordCount.rows[0].count) !== source.validation.summary.wordRecords
      ) {
        throw new Error('Existing immutable seed rows do not match the manifest. Refusing to repair or overwrite them.');
      }
      idempotentReplay = true;
    } else {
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
      const batch = await client.query(
        `INSERT INTO import_batches (source_id, source_filename, source_sha256, importer_version, status, report)
         VALUES ($1, 'resources/uthmani.json + resources/uthmani-words/*.json', $2, 'qke-immutable-seed-1.0.0', 'validated', $3::jsonb)
         RETURNING id`,
        [
          sourceRow.rows[0].id,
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

      const verseRows = Object.entries(source.verses).map(([key, row]) => {
        const [surah, ayah] = key.split(':').map(Number);
        return [batchId, key, row.id, surah, ayah, row.text, JSON.stringify(row)];
      });
      const wordRows = Object.entries(source.words).map(([key, row]) => {
        const [surah, ayah, position] = key.split(':').map(Number);
        return [batchId, key, row.id, surah, ayah, position, row.text, JSON.stringify(row)];
      });

      await insertRows(
        client,
        'qke_staging_verse_records',
        ['import_batch_id', 'source_record_key', 'source_record_id', 'surah_number', 'ayah_number', 'source_text', 'source_payload'],
        verseRows
      );
      await insertRows(
        client,
        'qke_staging_word_records',
        ['import_batch_id', 'source_record_key', 'source_record_id', 'surah_number', 'ayah_number', 'word_position', 'source_text', 'source_payload'],
        wordRows
      );

      const [verseCount, wordCount] = await Promise.all([
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_verse_records WHERE import_batch_id=$1', [batchId]),
        client.query('SELECT COUNT(*)::int AS count FROM qke_staging_word_records WHERE import_batch_id=$1', [batchId])
      ]);
      if (
        Number(verseCount.rows[0].count) !== source.validation.summary.verseRecords ||
        Number(wordCount.rows[0].count) !== source.validation.summary.wordRecords
      ) {
        throw new Error('Database row-count verification failed; transaction will be rolled back.');
      }

      await client.query(
        `INSERT INTO qke_uthmani_seed_manifest
          (dataset_key, import_batch_id, verses_source_sha256, words_source_sha256, shards_sha256,
           verse_record_count, word_record_count, source_identity_status, license_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          source.manifest.datasetKey, batchId, source.versesSha256, source.wordsSha256,
          source.shardsSha256, source.validation.summary.verseRecords,
          source.validation.summary.wordRecords, source.manifest.sourceIdentityStatus,
          source.manifest.licenseStatus
        ]
      );
      await client.query(
        "UPDATE import_batches SET status='imported', completed_at=now() WHERE id=$1",
        [batchId]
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
  return {
    datasetKey: source.manifest.datasetKey,
    batchId,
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
