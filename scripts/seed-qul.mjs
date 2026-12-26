#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLE = path.join(ROOT, 'resources', 'qul-bundle.zip');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

export function unzipEntries(bytes) {
  const end = Buffer.from(bytes).lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('Invalid ZIP archive: end record missing.');
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  const result = new Map();
  for (let i = 0; i < count; i += 1) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid ZIP central directory.');
    const method = bytes.readUInt16LE(offset + 10);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const localNameLength = bytes.readUInt16LE(localOffset + 26);
    const localExtraLength = bytes.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(start, start + compressedSize);
    if (method === 0) result.set(name, Buffer.from(compressed));
    else if (method === 8) result.set(name, inflateRawSync(compressed));
    else throw new Error('Unsupported ZIP compression method ' + method + ' in ' + name);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return result;
}

export function licenseFor(resourcePath) {
  if (resourcePath.includes('ayah-theme')) {
    return { label: 'Permission required', status: 'permission_required', url: null };
  }
  if (resourcePath.startsWith('morphology/')) {
    return { label: 'GNU GPL + Quranic Arabic Corpus terms (non-commercial research restriction)', status: 'review_required', url: 'https://corpus.quran.com/license.jsp' };
  }
  if (resourcePath.includes('/uthmani-')) {
    return { label: 'CC BY 3.0 + Tanzil terms (verbatim; attribution and source link required)', status: 'approved', url: 'https://tanzil.net/docs/text_license' };
  }
  return { label: 'CC BY 4.0', status: 'approved', url: 'https://creativecommons.org/licenses/by/4.0/' };
}

export function datasetKey(resourcePath) {
  return resourcePath.replace(/\.(json|db|sqlite)\.(zip|bz2)$/i, '')
    .replace(/[^a-zA-Z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').toLowerCase();
}

export function coordinates(key, row) {
  const loc = String(row?.verse_key ?? row?.location ?? row?.word_location ?? key ?? '');
  const match = loc.match(/(?:^|[^0-9])([1-9][0-9]{0,2}):([1-9][0-9]{0,2})(?::([1-9][0-9]{0,3}))?/);
  const surah = Number(row?.surah_number ?? row?.surah ?? match?.[1]);
  const ayah = Number(row?.ayah_number ?? row?.ayah ?? match?.[2]);
  const word = Number(row?.word_position ?? row?.word ?? match?.[3]);
  return {
    surah_number: Number.isInteger(surah) && surah >= 1 && surah <= 114 ? surah : null,
    ayah_number: Number.isInteger(ayah) && ayah > 0 ? ayah : null,
    word_position: Number.isInteger(word) && word > 0 ? word : null
  };
}

function recordKind(resourcePath, key) {
  if (resourcePath.startsWith('quran-script/')) return String(key).split(':').length === 3 ? 'word_text' : 'verse_text';
  if (resourcePath.includes('/quran-metadata-ayah')) return 'verse_metadata';
  if (resourcePath.includes('surah-name')) return 'surah_metadata';
  if (resourcePath.startsWith('quran-metadata/')) return 'division';
  if (resourcePath.startsWith('morphology/')) return 'morphology';
  if (resourcePath.startsWith('ayah-topics/')) return 'topic';
  if (resourcePath.startsWith('similar-ayah/')) return 'similarity';
  if (resourcePath.startsWith('mutashabihat/')) return 'mutashabihat';
  if (resourcePath.startsWith('ayah-theme/')) return 'theme';
  return 'other';
}

export function sqliteTables(bytes, tempDir, filename) {
  const file = path.join(tempDir, filename);
  fs.writeFileSync(file, bytes);
  const db = new DatabaseSync(file, { readOnly: true });
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const tables = names.map(({ name }) => ({
    name,
    rows: db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"').all()
  }));
  db.close();
  return tables;
}

function sourceUrl(resourcePath) {
  const resource = resourcePath.replace(/\.(json|db|sqlite)\.(zip|bz2)$/i, '');
  return 'https://qul.tarteel.ai/resources/' + resource.replace(/\/[^/]+$/, '');
}

export function normalizeRecords(resourcePath, key, entries) {
  return entries.map(([recordKey, value]) => {
    const row = value && typeof value === 'object' && !Array.isArray(value) ? value : { value };
    const kind = recordKind(resourcePath, recordKey);
    const text = typeof row.text === 'string' ? row.text : null;
    return {
      dataset_key: key,
      record_key: String(recordKey),
      record_kind: kind,
      edition_key: resourcePath.startsWith('quran-script/') ? resourcePath.split('/')[1] : null,
      ...coordinates(recordKey, row),
      text_original: text,
      text_search: resourcePath.includes('uthmani-simple') ? text : null,
      parent_key: row.parent_id == null ? null : String(row.parent_id),
      payload: row
    };
  });
}

function flatten(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value)
    : Array.isArray(value) ? value.map((row, index) => [String(index + 1), row]) : [['1', value]];
}

async function insertRows(client, rows) {
  for (let offset = 0; offset < rows.length; offset += 300) {
    const batch = rows.slice(offset, offset + 300);
    const values = [];
    const tuples = batch.map((row) => {
      const start = values.length;
      values.push(row.dataset_key, row.record_key, row.record_kind, row.edition_key,
        row.surah_number, row.ayah_number, row.word_position, row.text_original,
        row.text_search, row.parent_key, JSON.stringify(row.payload));
      return '(' + Array.from({ length: 11 }, (_, i) => '$' + (start + i + 1)).join(',') + ')';
    });
    await client.query(
      'INSERT INTO qke_qul_records (dataset_key,record_key,record_kind,edition_key,surah_number,ayah_number,word_position,text_original,text_search,parent_key,payload) VALUES ' +
      tuples.join(',') + ' ON CONFLICT (dataset_key,record_key) DO NOTHING',
      values
    );
  }
}

async function seed() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  if (!fs.existsSync(BUNDLE)) throw new Error('QUL bundle missing: ' + BUNDLE);
  const { Pool } = await import('pg');
  const bundle = fs.readFileSync(BUNDLE);
  const bundleHash = sha256(bundle);
  const outer = unzipEntries(bundle);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-qul-'));
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, application_name: 'qke-qul-seeder' });
  const report = { bundleSha256: bundleHash, imported: [], withheld: [], totalRecords: 0 };
  const datasets = [];

  try {
    for (const [resourcePath, archive] of outer) {
      if (!/\.(json|db|sqlite)\.(zip|bz2)$/i.test(resourcePath)) continue;
      const isDb = /\.(db|sqlite)\.zip$/i.test(resourcePath);
      const siblingJson = resourcePath.replace(/\.(db|sqlite)\.zip$/i, '.json.zip');
      if (isDb && outer.has(siblingJson)) continue;

      const inner = unzipEntries(archive);
      const [innerName, bytes] = inner.entries().next().value ?? [];
      if (!innerName || !bytes) continue;
      let entries = [];
      if (innerName.endsWith('.json')) {
        entries = flatten(JSON.parse(bytes.toString('utf8')));
      } else if (innerName.endsWith('.db') || innerName.endsWith('.sqlite')) {
        const tables = sqliteTables(bytes, tempDir, datasetKey(resourcePath).replaceAll('.', '_') + '.sqlite');
        entries = tables.flatMap(({ name, rows }) => rows.map((row, index) => [
          name + ':' + (row.id ?? row.topic_id ?? row.verse_key ?? row.location ?? row.word_location ?? index + 1),
          { _table: name, ...row }
        ]));
      } else continue;

      const normalized = normalizeRecords(resourcePath, datasetKey(resourcePath), entries);
      const expected = resourcePath.startsWith('quran-script/')
        ? (resourcePath.includes('word-by-word') ? 83668 : 6236)
        : resourcePath.includes('/quran-metadata-ayah.') ? 6236
        : resourcePath.includes('surah-name') ? 114
        : resourcePath.includes('-juz.') ? 30
        : resourcePath.includes('-hizb.') ? 60
        : resourcePath.includes('-manzil.') ? 7
        : resourcePath.includes('-rub.') ? 240
        : resourcePath.includes('-ruku.') ? 558
        : resourcePath.includes('-sajda.') ? 15 : null;
      if (expected !== null && normalized.length !== expected) {
        throw new Error(resourcePath + ': expected ' + expected + ' records; found ' + normalized.length);
      }
      datasets.push({
        key: datasetKey(resourcePath), resourcePath, sourceUrl: sourceUrl(resourcePath),
        license: licenseFor(resourcePath), sourceSha: sha256(archive), records: normalized
      });
    }

    const scripts = datasets.filter((item) => item.resourcePath.startsWith('quran-script/'));
    if (scripts.length !== 6) throw new Error('Expected six Quran script editions; found ' + scripts.length);
    if (!datasets.some((item) => item.resourcePath.includes('surah-name') && item.records.length === 114)) {
      throw new Error('The 114-surah metadata is missing or incomplete.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('qke:qul-unified-bundle-v1'))");
      for (const dataset of datasets) {
        const allowed = dataset.license.status === 'approved';
        const old = await client.query('SELECT source_sha256 FROM qke_qul_datasets WHERE dataset_key=$1 FOR UPDATE', [dataset.key]);
        if (old.rowCount && old.rows[0].source_sha256.trim() !== dataset.sourceSha) {
          throw new Error('Source checksum changed for ' + dataset.key + '; publish a new immutable version.');
        }
        const attribution = dataset.resourcePath.includes('/uthmani-')
          ? 'Tanzil Quran Text. Copyright (C) 2007-2021 Tanzil Project. CC BY 3.0. Source: https://tanzil.net. Keep this text verbatim and include this notice in copies.'
          : null;
        await client.query(
          'INSERT INTO qke_qul_datasets (dataset_key,resource_path,source_url,license_label,license_url,license_status,imported,record_count,source_sha256,metadata,imported_at) ' +
          'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,CASE WHEN $7 THEN now() ELSE NULL END) ' +
          'ON CONFLICT (dataset_key) DO UPDATE SET source_url=EXCLUDED.source_url,license_label=EXCLUDED.license_label,license_url=EXCLUDED.license_url,license_status=EXCLUDED.license_status,imported=EXCLUDED.imported,record_count=EXCLUDED.record_count,metadata=EXCLUDED.metadata,imported_at=EXCLUDED.imported_at',
          [dataset.key, dataset.resourcePath, dataset.sourceUrl, dataset.license.label, dataset.license.url,
            dataset.license.status, allowed, allowed ? dataset.records.length : 0, dataset.sourceSha,
            JSON.stringify({ bundleSha256: bundleHash, originalArchive: dataset.resourcePath, requiredAttribution: attribution })]
        );
        if (allowed) {
          await insertRows(client, dataset.records);
          const actual = await client.query('SELECT count(*)::int AS n FROM qke_qul_records WHERE dataset_key=$1', [dataset.key]);
          if (actual.rows[0].n !== dataset.records.length) throw new Error('Record count mismatch for ' + dataset.key);
          report.imported.push({ dataset: dataset.key, records: dataset.records.length });
          report.totalRecords += dataset.records.length;
        } else {
          report.withheld.push({ dataset: dataset.key, reason: dataset.license.label, records: dataset.records.length });
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await pool.end();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

export { seed };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seed().catch((error) => {
    console.error('[qke-qul-seed] failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
