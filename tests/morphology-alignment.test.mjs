import test from 'node:test';
import assert from 'node:assert/strict';
import { alignMorphologyRecords, canonicalOccurrenceKey, normalizeForAlignment, payloadSha256 } from '../packages/morphology/src/matching.mjs';

const canonical = [
  { occurrenceId: 'w1', canonicalKey: 'uthmani:1:1:1', surah: 1, ayah: 1, position: 1, token: 'بِسْمِ' },
  { occurrenceId: 'w2', canonicalKey: 'uthmani:1:1:2', surah: 1, ayah: 1, position: 2, token: 'اللَّهِ' },
];

test('canonical occurrence keys are deterministic and edition-scoped', () => {
  assert.equal(canonicalOccurrenceKey({ editionKey: 'uthmani', surah: 1, ayah: 1, position: 2 }), 'uthmani:1:1:2');
  assert.notEqual(canonicalOccurrenceKey({ editionKey: 'uthmani', surah: 1, ayah: 1, position: 2 }), canonicalOccurrenceKey({ editionKey: 'imlaei', surah: 1, ayah: 1, position: 2 }));
  assert.throws(() => canonicalOccurrenceKey({ editionKey: 'uthmani', surah: 115, ayah: 1, position: 1 }), RangeError);
});

test('alignment requires coordinate and normalized token agreement', () => {
  const rows = alignMorphologyRecords([{ sourceRecordKey: 's1', surah: 1, ayah: 1, position: 1, token: 'بسم' }], canonical);
  assert.equal(rows[0].status, 'matched');
  assert.equal(rows[0].candidateOccurrenceId, 'w1');
});

test('alignment never guesses across missing, ambiguous, or mismatched coordinates', () => {
  const rows = alignMorphologyRecords([
    { sourceRecordKey: 'missing', surah: 2, ayah: 1, position: 1, token: 'الم' },
    { sourceRecordKey: 'mismatch', surah: 1, ayah: 1, position: 1, token: 'الحمد' },
    { sourceRecordKey: 'ambiguous', surah: 1, ayah: 1, position: 2, token: 'الله' },
  ], [...canonical, { ...canonical[1], occurrenceId: 'w2-copy' }]);
  assert.deepEqual(rows.map(x => x.status), ['unmatched_coordinate', 'token_mismatch', 'ambiguous_coordinate']);
});

test('duplicate source record keys are rejected explicitly', () => {
  const source = { sourceRecordKey: 'same', surah: 1, ayah: 1, position: 1, token: 'بسم' };
  assert.deepEqual(alignMorphologyRecords([source, source], canonical).map(x => x.status), ['matched', 'duplicate_source_key']);
});

test('alignment normalization and payload hashes are stable', () => {
  assert.equal(normalizeForAlignment('إِلَىٰ'), 'الي');
  assert.equal(payloadSha256({ b: 2, a: 1 }), payloadSha256({ b: 2, a: 1 }));
});
