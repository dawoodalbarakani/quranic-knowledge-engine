import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateDatasets } from '../scripts/validate-datasets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESOURCES = path.join(ROOT, 'resources');
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

test('repository Uthmani resources preserve complete source records and expected integrity facts', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(RESOURCES, 'uthmani-manifest.json'), 'utf8'));
  const verseBytes = fs.readFileSync(path.join(ROOT, manifest.verseFile));
  assert.equal(hash(verseBytes), manifest.sourceChecksums.versesSha256);

  const verses = JSON.parse(verseBytes.toString('utf8'));
  const surahs = JSON.parse(fs.readFileSync(path.join(ROOT, manifest.surahMetadataFile), 'utf8'));
  assert.equal(surahs.length, 114);
  assert.deepEqual(surahs.map((row) => row.number), Array.from({ length: 114 }, (_, index) => index + 1));
  const wordDir = path.join(ROOT, manifest.wordDirectory);
  const shardNames = fs.readdirSync(wordDir)
    .filter((name) => /^part-\d+\.json$/.test(name))
    .sort((a, b) => a.localeCompare(b));
  assert.equal(shardNames.length, 10);

  const words = {};
  for (const name of shardNames) {
    const shard = JSON.parse(fs.readFileSync(path.join(wordDir, name), 'utf8'));
    for (const [key, row] of Object.entries(shard)) {
      assert.equal(Object.hasOwn(words, key), false, `duplicate source key ${key}`);
      words[key] = row;
    }
  }

  const report = validateDatasets(verses, words);
  assert.equal(report.ok, true, report.errors.join('; '));
  assert.deepEqual(
    {
      verses: report.summary.verseRecords,
      words: report.summary.wordRecords,
      surahs: report.summary.distinctSurahs,
      numericOnlyWords: report.summary.numericOnlyWordRecords,
      markerPrefixWords: report.summary.markerPrefixRecords,
      nonContiguousVerses: report.summary.nonContiguousVerses,
      missingWordVerses: report.summary.missingWordVerses
    },
    manifest.expectedCounts && {
      ...manifest.expectedCounts,
      nonContiguousVerses: 0,
      missingWordVerses: 0
    }
  );
  assert.equal(manifest.sourceIdentityStatus, 'pending_review');
  assert.equal(manifest.licenseStatus, 'unknown_pending_review');
  assert.equal(manifest.sourceChecksums.wordsSha256.length, 64);
});

test('runtime JSON upload routes and importer are removed in favor of repository seeding', () => {
  for (const relativePath of [
    'apps/web/src/app/api/admin/imports/route.ts',
    'apps/web/src/app/v1/admin/imports/route.ts',
    'apps/web/src/app/[locale]/admin/imports/page.tsx',
    'apps/web/src/components/admin/quran-import-workbench.tsx',
    'apps/web/src/lib/qke-quran-importer.ts',
    'scripts/import-datasets.mjs'
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, relativePath)), false, relativePath);
  }
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(packageJson.scripts['data:import'], undefined);
  assert.equal(packageJson.scripts['data:seed:uthmani'], 'node scripts/seed-uthmani.mjs');
  const seeder = fs.readFileSync(path.join(ROOT, 'scripts/seed-uthmani.mjs'), 'utf8');
  assert.match(seeder, /INSERT INTO quran_verse_texts/);
  assert.match(seeder, /INSERT INTO quran_word_occurrences/);
  assert.match(seeder, /INSERT INTO qke_staging_word_records/);
  const migration = fs.readFileSync(path.join(ROOT, 'database/migrations/014_immutable_uthmani_seed.sql'), 'utf8');
  assert.match(migration, /ON quran_verse_texts/);
  assert.match(migration, /ON quran_word_occurrences/);
});
