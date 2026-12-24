import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlignmentReport, parseCanonicalRecords, parseSourceRecords } from '../packages/morphology/src/adapter.mjs';

test('adapter accepts neutral source records with multiple analyses per word', () => {
  const rows = parseSourceRecords({ records: [{ id: 'q1', location: '1:1:1', word: 'بِسْمِ', analyses: [{ pos: 'N' }, { pos: 'PREP' }] }] });
  assert.equal(rows[0].sourceRecordKey, 'q1');
  assert.equal(rows[0].analyses.length, 2);
});

test('adapter rejects incomplete or malformed source records', () => {
  assert.throws(() => parseSourceRecords([{ location: '1:1:1', word: 'بسم' }]), /sourceRecordKey/);
  assert.throws(() => parseSourceRecords([{ id: 'q1', location: '1:1', word: 'بسم' }]), /invalid coordinates/);
  assert.throws(() => parseSourceRecords([{ id: 'q1', location: '1:1:1', word: 'بسم', analyses: 'noun' }]), /analyses must be an array/);
});

test('adapter report records alignment and explicitly performs no import', () => {
  const source = parseSourceRecords([{ id: 'q1', location: '1:1:1', word: 'بسم', analyses: [{ pos: 'N' }] }]);
  const canonical = parseCanonicalRecords([{ occurrenceId: 'w1', canonicalKey: 'uthmani:1:1:1', surah: 1, ayah: 1, position: 1, token: 'بِسْمِ' }]);
  const report = createAlignmentReport(source, canonical, { dataset: 'sample' });
  assert.equal(report.counts.matched, 1);
  assert.equal(report.policy.importPerformed, false);
  assert.equal(report.policy.rootsInferred, false);
  assert.match(report.sourcePayloadSha256, /^[a-f0-9]{64}$/);
});

test('canonical adapter requires stable occurrence identity', () => {
  assert.throws(() => parseCanonicalRecords([{ surah: 1, ayah: 1, position: 1, token: 'بسم' }]), /occurrenceId and canonicalKey/);
});
