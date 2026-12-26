import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { buildSearchRequest } from '../packages/search/src/search.mjs';
import {
  qulVerseSearchSql, qulWordSearchSql, qulSurahVersesSql, qulSurahWordsSql, qulSurahMetadataSql
} from '../packages/search/src/qul-search.mjs';

const databaseUrl = process.env.DATABASE_URL;

test('PostgreSQL QUL store serves Quran reading and both search projections', { skip: !databaseUrl }, async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 });
  try {
    const datasets = await pool.query(
      `SELECT resource_path, imported, record_count
       FROM qke_qul_datasets
       WHERE resource_path IN (
         'quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip',
         'quran-script/uthmani-simple-word-by-word/uthmani-simple.json.zip',
         'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip',
         'quran-script/uthmani-word-by-word/uthmani.json.zip'
       )`
    );
    const datasetPaths = datasets.rows.map((row) => row.resource_path).sort();
    console.log('QUL script dataset paths:', JSON.stringify(datasetPaths));
    assert.equal(new Set(datasetPaths).size, 4);
    assert.equal(datasets.rowCount, 4);
    assert.ok(datasets.rows.every((row) => row.imported));
    assert.ok(datasets.rows.some((row) => row.record_count === 6236));
    assert.ok(datasets.rows.some((row) => row.record_count === 83668));

    const surahMetadata = await pool.query(qulSurahMetadataSql().text);
    assert.equal(surahMetadata.rowCount, 114);
    assert.equal(surahMetadata.rows[0].name_ar, 'الفاتحة');

    const verses = await pool.query(qulSurahVersesSql(1).text, [1]);
    assert.equal(verses.rowCount, 7);
    assert.match(verses.rows[0].text_original, /بِسْمِ/);

    const words = await pool.query(qulSurahWordsSql(1, 1).text, [1, 1]);
    assert.equal(words.rowCount, 4);
    assert.match(words.rows[0].text_original, /بِسْمِ/);

    const verseSearch = qulVerseSearchSql(buildSearchRequest({ q: 'الحمد', mode: 'contains', surah: '1' }));
    const versesFound = await pool.query(verseSearch.text, verseSearch.values);
    assert.ok(versesFound.rows.some((row) => row.ayah_number === 2));
    assert.match(versesFound.rows.find((row) => row.ayah_number === 2).text_original, /ٱلْحَمْدُ/);

    const wordSearch = qulWordSearchSql(buildSearchRequest({ q: 'الحمد', mode: 'exact', surah: '1' }));
    const wordsFound = await pool.query(wordSearch.text, wordSearch.values);
    assert.ok(wordsFound.rows.some((row) => row.ayah_number === 2));
    assert.match(wordsFound.rows.find((row) => row.ayah_number === 2).text_original, /ٱلْحَمْدُ/);
  } finally {
    await pool.end();
  }
});
