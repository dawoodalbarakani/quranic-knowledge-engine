#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { validateDatasets } from './validate-datasets.mjs';
const { Pool } = pg;

function argsOf(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--') continue;
    if (argv[i] === '--help') a.help = true;
    else if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[++i];
  }
  return a;
}
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const coords = (key, count) => {
  const p = key.split(':');
  if (p.length !== count || p.some(x => !/^\d+$/.test(x))) throw new Error('Invalid source key: ' + key);
  return p.map(Number);
};

export async function importDatasets({ versesPath, wordsPath, reportPath = 'data/reports/p1-validation-report.json', batchSize = 1000 }) {
  const verses = JSON.parse(fs.readFileSync(versesPath, 'utf8'));
  const words = JSON.parse(fs.readFileSync(wordsPath, 'utf8'));
  const validation = validateDatasets(verses, words);
  const report = {
    generatedAt: new Date().toISOString(),
    sourceFiles: {
      verses: { name: path.basename(versesPath), sha256: hash(versesPath) },
      words: { name: path.basename(wordsPath), sha256: hash(wordsPath) }
    },
    ...validation
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  if (!validation.ok) throw new Error('Validation failed. No database writes were performed.');

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  let batchId;
  try {
    await client.query('BEGIN');
    const combinedHash = crypto.createHash('sha256')
      .update(report.sourceFiles.verses.sha256 + report.sourceFiles.words.sha256).digest('hex');
    const existing = await client.query(
      'SELECT id, status FROM import_batches WHERE source_sha256=$1',
      [combinedHash]
    );
    if (existing.rowCount) {
      await client.query('ROLLBACK');
      return { batchId: existing.rows[0].id, status: existing.rows[0].status, idempotentReplay: true,
        verseRecords: Object.keys(verses).length, wordRecords: Object.keys(words).length, reportPath };
    }
    const source = await client.query(
      'INSERT INTO sources (title, source_type, license_identifier, metadata) VALUES ($1,$2,$3,$4::jsonb) RETURNING id',
      ['Supplied Uthmani JSON archives', 'quran_text_dataset', 'unknown_pending_review',
       JSON.stringify({ note: 'Verify source edition and redistribution license before publication.' })]
    );
    const sourceId = source.rows[0].id;
    const batch = await client.query(
      'INSERT INTO import_batches (source_id,source_filename,source_sha256,importer_version,status,report) VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING id',
      [sourceId, path.basename(versesPath) + ' + ' + path.basename(wordsPath), combinedHash,
       'qke-p1-staging-importer-0.1.0', 'validated', JSON.stringify(report)]
    );
    batchId = batch.rows[0].id;

    const vrows = Object.entries(verses);
    for (let offset = 0; offset < vrows.length; offset += batchSize) {
      const params = [];
      const tuples = vrows.slice(offset, offset + batchSize).map(([key, row]) => {
        const [surah, ayah] = coords(key, 2);
        const n = params.length;
        params.push(batchId, key, row.id, surah, ayah, row.text, JSON.stringify(row));
        return '($' + (n+1) + ',$' + (n+2) + ',$' + (n+3) + ',$' + (n+4) + ',$' + (n+5) + ',$' + (n+6) + ',$' + (n+7) + '::jsonb)';
      });
      await client.query(
        'INSERT INTO qke_staging_verse_records (import_batch_id,source_record_key,source_record_id,surah_number,ayah_number,source_text,source_payload) VALUES ' +
        tuples.join(',') + ' ON CONFLICT (import_batch_id,source_record_key) DO NOTHING', params);
    }

    const wrows = Object.entries(words);
    for (let offset = 0; offset < wrows.length; offset += batchSize) {
      const params = [];
      const tuples = wrows.slice(offset, offset + batchSize).map(([key, row]) => {
        const [surah, ayah, position] = coords(key, 3);
        const n = params.length;
        params.push(batchId, key, row.id, surah, ayah, position, row.text, JSON.stringify(row));
        return '($' + (n+1) + ',$' + (n+2) + ',$' + (n+3) + ',$' + (n+4) + ',$' + (n+5) + ',$' + (n+6) + ',$' + (n+7) + ',$' + (n+8) + '::jsonb)';
      });
      await client.query(
        'INSERT INTO qke_staging_word_records (import_batch_id,source_record_key,source_record_id,surah_number,ayah_number,word_position,source_text,source_payload) VALUES ' +
        tuples.join(',') + ' ON CONFLICT (import_batch_id,source_record_key) DO NOTHING', params);
    }
    await client.query("UPDATE import_batches SET status='imported', completed_at=now() WHERE id=$1", [batchId]);
    await client.query('COMMIT');
    return { batchId, sourceId, verseRecords: vrows.length, wordRecords: wrows.length, reportPath };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

const args = argsOf(process.argv.slice(2));
if (args.help) {
  console.log('Usage: DATABASE_URL=... node scripts/import-datasets.mjs --verses verses.json --words words.json [--report report.json] [--batch-size 1000]');
} else if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  if (!args.verses || !args.words || !process.env.DATABASE_URL) {
    console.error('Require --verses, --words and DATABASE_URL. Use --help.');
    process.exit(2);
  }
  importDatasets({
    versesPath: args.verses, wordsPath: args.words,
    reportPath: args.report ?? 'data/reports/p1-validation-report.json',
    batchSize: Number(args['batch-size'] ?? 1000)
  }).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exit(1); });
}
