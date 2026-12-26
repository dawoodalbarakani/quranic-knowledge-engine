# Uthmani Quran dataset: immutable database seed

## Repository sources

- Verse records: `resources/uthmani.json` (6,236 records).
- Word records: `resources/uthmani-words/part-*.json` (83,668 records split into ten valid JSON objects to keep GitHub blobs manageable).
- Source checksums and expected record counts: `resources/uthmani-manifest.json`.

The word shards were created from the supplied word JSON without changing any record key, field value, or Arabic text. The original source-file SHA-256 is retained in the manifest; the seed command also calculates a checksum for the committed shard set.

## Seed and deployment

The production entrypoint runs PostgreSQL migrations and then `scripts/seed-uthmani.mjs` when `SEED_UTHMANI_ON_BOOT=true`. The seeder:

1. Verifies the verse source checksum and loads all word shards in deterministic order.
2. Validates keys, IDs, coverage, contiguous word positions, 114 surahs, numeric-only records, and ۞ marker records.
3. Inserts source records into the staging tables using one deterministic import batch.
4. Verifies database row counts in the same transaction and records the seed manifest.
5. Builds the existing search projection from the immutable source records.

Run manually with `DATABASE_URL=...`:

```sh
npm run data:seed:uthmani
```

The operation is idempotent. If the manifest exists but any checksum or count differs, the command stops instead of overwriting the dataset.

## Immutability and preservation

- Source staging rows reject UPDATE, DELETE, and TRUNCATE.
- Search-document original text cannot be changed or deleted; normalized/search projection fields may be rebuilt.
- Numeric-only word records (6,236) and ۞ markers (199) are preserved.
- No tashkeel, pause sign, Uthmani glyph, or source text is stripped, normalized, or autocorrected in the original-text columns.
- Normalized Arabic is stored only in derived search fields.
- Morphology, roots, annotations, and reviewed claims remain separate mutable research data.

## Provenance caveat

The supplied files' exact edition identity and redistribution license have not yet been verified. The seed manifest therefore keeps `sourceIdentityStatus=pending_review` and `licenseStatus=unknown_pending_review`; the dataset must not be represented as a verified canonical edition or as licensed for redistribution until those checks are completed.
