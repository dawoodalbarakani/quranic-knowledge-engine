import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { unzipEntries, licenseFor, normalizeRecords as makeRecords, coordinates, sqliteTables } from '../scripts/seed-qul.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLE = path.join(ROOT, 'resources', 'qul-bundle.zip');

test('outer bundle and all nested archives are readable', () => {
  const outer = unzipEntries(fs.readFileSync(BUNDLE));
  assert.equal(outer.size, 40);
  assert.equal([...outer.keys()].filter((n) => /\.(json|db|sqlite)\.(zip|bz2)$/i.test(n)).length, 39);
});

test('six script editions have complete verse and word counts', () => {
  const outer = unzipEntries(fs.readFileSync(BUNDLE));
  const scripts = [...outer.entries()].filter(([n]) => n.startsWith('quran-script/') && n.endsWith('.json.zip'));
  assert.equal(scripts.length, 6);
  for (const [name, archive] of scripts) {
    const [jsonBytes] = unzipEntries(archive).values();
    const rows = JSON.parse(jsonBytes.toString('utf8'));
    assert.equal(Object.keys(rows).length, name.includes('word-by-word') ? 83668 : 6236, name);
  }
});

test('Quran metadata cardinalities are complete', () => {
  const outer = unzipEntries(fs.readFileSync(BUNDLE));
  const expected = [
    ['quran-metadata/surah-names/quran-metadata-surah-name.json.zip', 114],
    ['quran-metadata/juz/quran-metadata-juz.json.zip', 30],
    ['quran-metadata/hizb/quran-metadata-hizb.json.zip', 60],
    ['quran-metadata/manzil/quran-metadata-manzil.json.zip', 7],
    ['quran-metadata/rub/quran-metadata-rub.json.zip', 240],
    ['quran-metadata/ruku/quran-metadata-ruku.json.zip', 558],
    ['quran-metadata/sajda/quran-metadata-sajda.json.zip', 15]
  ];
  for (const [name, count] of expected) {
    const [bytes] = unzipEntries(outer.get(name)).values();
    assert.equal(Object.keys(JSON.parse(bytes.toString('utf8'))).length, count, name);
  }
});

test('Uthmani Simple search text is preserved verbatim', () => {
  const outer = unzipEntries(fs.readFileSync(BUNDLE));
  const name = 'quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip';
  const [bytes] = unzipEntries(outer.get(name)).values();
  const parsed = JSON.parse(bytes.toString('utf8'));
  const [key, row] = Object.entries(parsed)[0];
  const record = makeRecords(name, 'test.simple', [[key, row]])[0];
  assert.equal(record.text_search, row.text);
  assert.equal(record.text_original, row.text);
  assert.deepEqual(coordinates(key, row), { surah_number: 1, ayah_number: 1, word_position: null });
});

test('license gates hold morphology and permission-required themes', () => {
  assert.equal(licenseFor('quran-script/uthmani-word-by-word/uthmani.json.zip').status, 'approved');
  assert.equal(licenseFor('morphology/word-lemma/word-lemma.db.zip').status, 'review_required');
  assert.equal(licenseFor('ayah-theme/ayah-theme/ayah-themes.db.zip').status, 'permission_required');
});

test('SQLite morphology tables are readable and complete', () => {
  const outer = unzipEntries(fs.readFileSync(BUNDLE));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-qul-test-'));
  try {
    const [bytes] = unzipEntries(outer.get('morphology/word-lemma/word-lemma.db.zip')).values();
    const tables = sqliteTables(bytes, temp, 'word-lemma.sqlite');
    assert.deepEqual(tables.map((t) => t.name).sort(), ['lemma_words', 'lemmas']);
    assert.equal(tables.find((t) => t.name === 'lemmas').rows.length, 4817);
    assert.equal(tables.find((t) => t.name === 'lemma_words').rows.length, 72510);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
