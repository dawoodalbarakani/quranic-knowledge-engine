import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSearchRequest } from '../packages/search/src/search.mjs';
import {
  qulVerseSearchSql, qulWordSearchSql, qulSurahIndexSql, qulSurahVersesSql, qulSurahWordsSql
} from '../packages/search/src/qul-search.mjs';

test('QUL verse search reads unvocalized search text and returns Uthmani display text', () => {
  const sql = qulVerseSearchSql(buildSearchRequest({ q: 'الحمد', mode: 'contains', surah: '1' }));
  assert.match(sql.text, /qke_qul_records/);
  assert.match(sql.text, /uthmani-simple-ayah-by-ayah/);
  assert.match(sql.text, /uthmani-ayah-by-ayah/);
  assert.match(sql.text, /s\.text_search ILIKE/);
  assert.deepEqual(sql.countValues, ['%الحمد%', 1]);
  assert.deepEqual(sql.values, ['%الحمد%', 1, 25, 0]);
  assert.doesNotMatch(sql.text, /qke_search_verse_documents/);
});

test('whole-verse word mode uses token boundaries and parameterized values', () => {
  const sql = qulVerseSearchSql(buildSearchRequest({ q: 'الله', mode: 'word' }));
  assert.match(sql.text, /text_search ~\*/);
  assert.deepEqual(sql.countValues, ['(^|\\s)الله(\\s|$)']);
});

test('QUL word search joins plain search tokens to Uthmani word display records', () => {
  const sql = qulWordSearchSql(buildSearchRequest({ q: 'الله', mode: 'exact' }));
  assert.match(sql.text, /uthmani-simple-word-by-word/);
  assert.match(sql.text, /uthmani-word-by-word/);
  assert.match(sql.text, /s\.text_search = \$1/);
  assert.match(sql.text, /word_position/);
  assert.match(sql.text, /text_search !~ '\^\[٠-٩0-9\]\+\
});

test('QUL reading queries target the unified immutable records', () => {
  assert.match(qulSurahIndexSql().text, /qke_qul_records/);
  assert.deepEqual(qulSurahVersesSql(2).values, [2]);
  assert.deepEqual(qulSurahWordsSql(2, 255).values, [2, 255]);
  assert.match(qulSurahWordsSql(2, 255).text, /AND w\.ayah_number=\$2/);
});
/);
});

test('QUL reading queries target the unified immutable records', () => {
  assert.match(qulSurahIndexSql().text, /qke_qul_records/);
  assert.deepEqual(qulSurahVersesSql(2).values, [2]);
  assert.deepEqual(qulSurahWordsSql(2, 255).values, [2, 255]);
  assert.match(qulSurahWordsSql(2, 255).text, /AND w\.ayah_number=\$2/);
});
