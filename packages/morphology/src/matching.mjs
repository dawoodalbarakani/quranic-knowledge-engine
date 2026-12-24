import { createHash } from 'node:crypto';

const INTEGER = Number.isSafeInteger;

/** Stable identity for a word position within a named Quran text edition. */
export function canonicalOccurrenceKey({ editionKey, surah, ayah, position }) {
  if (typeof editionKey !== 'string' || !editionKey.trim()) throw new TypeError('editionKey is required');
  for (const [name, value, max] of [['surah', surah, 114], ['ayah', ayah, 286], ['position', position, 1000]]) {
    if (!INTEGER(value) || value < 1 || value > max) throw new RangeError(`${name} is outside the supported coordinate range`);
  }
  return `${editionKey.trim()}:${surah}:${ayah}:${position}`;
}

/** Matching normalization only; canonical source text is never modified. */
export function normalizeForAlignment(value) {
  return String(value ?? '').normalize('NFC')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '')
    .replace(/\u0640/gu, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ى/gu, 'ي')
    .replace(/\s+/gu, ' ').trim();
}

/**
 * Align source analyses by explicit coordinates, never by text similarity alone.
 * sourceRows: [{ sourceRecordKey, surah, ayah, position, token }]
 * canonicalRows: [{ occurrenceId, canonicalKey, surah, ayah, position, token }]
 */
export function alignMorphologyRecords(sourceRows, canonicalRows) {
  const byCoordinate = new Map();
  for (const row of canonicalRows) {
    const key = `${row.surah}:${row.ayah}:${row.position}`;
    const bucket = byCoordinate.get(key) ?? [];
    bucket.push(row);
    byCoordinate.set(key, bucket);
  }

  const seenSourceKeys = new Set();
  const results = [];
  for (const source of sourceRows) {
    const sourceKey = String(source.sourceRecordKey ?? '');
    if (!sourceKey) {
      results.push({ status: 'invalid_source_key', sourceRecordKey: null });
      continue;
    }
    if (seenSourceKeys.has(sourceKey)) {
      results.push({ status: 'duplicate_source_key', sourceRecordKey: sourceKey });
      continue;
    }
    seenSourceKeys.add(sourceKey);
    const candidates = byCoordinate.get(`${source.surah}:${source.ayah}:${source.position}`) ?? [];
    if (candidates.length === 0) {
      results.push({ status: 'unmatched_coordinate', sourceRecordKey: sourceKey });
      continue;
    }
    if (candidates.length > 1) {
      results.push({ status: 'ambiguous_coordinate', sourceRecordKey: sourceKey, candidateOccurrenceIds: candidates.map(x => x.occurrenceId) });
      continue;
    }
    const candidate = candidates[0];
    if (normalizeForAlignment(source.token) !== normalizeForAlignment(candidate.token)) {
      results.push({ status: 'token_mismatch', sourceRecordKey: sourceKey, candidateOccurrenceId: candidate.occurrenceId,
        sourceToken: source.token, canonicalToken: candidate.token });
      continue;
    }
    results.push({ status: 'matched', sourceRecordKey: sourceKey, candidateOccurrenceId: candidate.occurrenceId,
      canonicalKey: candidate.canonicalKey });
  }
  return results;
}

/** Hash a stable JSON representation for import provenance/idempotency. */
export function payloadSha256(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
