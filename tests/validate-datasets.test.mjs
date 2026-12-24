import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDatasets } from '../scripts/validate-datasets.mjs';

const verses = {
  '1:1': { id: 1, verse_key: '1:1', surah: 1, ayah: 1, text: 'بِسْمِ اللَّهِ' },
  '1:2': { id: 2, verse_key: '1:2', surah: 1, ayah: 2, text: 'الْحَمْدُ لِلَّهِ' }
};
const words = {
  '1:1:1': { id: 1, surah: '1', ayah: '1', word: '1', location: '1:1:1', text: 'بِسْمِ' },
  '1:1:2': { id: 2, surah: '1', ayah: '1', word: '2', location: '1:1:2', text: '١' },
  '1:2:1': { id: 3, surah: '1', ayah: '2', word: '1', location: '1:2:1', text: '۞ الْحَمْدُ' },
  '1:2:2': { id: 4, surah: '1', ayah: '2', word: '2', location: '1:2:2', text: 'لِلَّهِ' }
};

test('validates coordinate coverage and preserves marker-like records', () => {
  const result = validateDatasets(verses, words);
  assert.equal(result.ok, true);
  assert.equal(result.summary.verseRecords, 2);
  assert.equal(result.summary.wordRecords, 4);
  assert.equal(result.summary.numericOnlyWordRecords, 1);
  assert.equal(result.summary.markerPrefixRecords, 1);
  assert.equal(result.policy.numericOnlyRecordsRemoved, false);
  assert.equal(result.policy.quranicMarkersRemoved, false);
});

test('rejects a word that points to a missing verse', () => {
  const invalid = { ...words, '2:1:1': { id: 5, surah: '2', ayah: '1', word: '1', location: '2:1:1', text: 'الم' } };
  const result = validateDatasets(verses, invalid);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('references missing verse')));
});

test('rejects duplicate word ids and non-contiguous positions', () => {
  const invalid = {
    ...words,
    '1:1:3': { id: 1, surah: '1', ayah: '1', word: '3', location: '1:1:3', text: 'x' }
  };
  const result = validateDatasets(verses, invalid);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('Duplicate word record id')));
});

test('rejects coordinate mismatches', () => {
  const invalid = { ...words, '1:1:1': { ...words['1:1:1'], location: '1:1:9' } };
  const result = validateDatasets(verses, invalid);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes('coordinate fields mismatch')));
});
