# Quranic morphology alignment

This package provides deterministic, coordinate-first alignment primitives for morphology source datasets. It does not infer roots, lemmas, or grammatical analyses.

## Safety properties

- Coordinates (surah, ayah, word position) are the primary alignment key.
- Token comparison is a secondary integrity check, not a fuzzy search mechanism.
- Ambiguous coordinates, duplicate source keys, missing coordinates, and token mismatches remain explicit outcomes and must not be auto-imported.
- Canonical Quran text is never rewritten; normalization is alignment-only.
- Dataset licensing, source claims, and scholarly review gates remain enforced by PostgreSQL migration `006_morphology_provenance.sql`.

## Input contract

Adapters should normalize external files into `SourceWord` records and load canonical QKE word rows into `CanonicalWord` records. This package intentionally does not assume a vendor-specific QuranMorph file schema.

## Alignment report CLI

The adapter consumes a **neutral QKE input contract**. It is not yet a vendor-specific QuranMorph parser because the official delivered file schema has not been obtained or verified.

Source JSON may be an array or `{ "records": [...] }`. Each record requires a stable `sourceRecordKey` (or `recordKey`/`id`), a `location` in `surah:ayah:word` form or explicit `surah`, `ayah`, and `position`, plus a token in `token`, `word`, or `text`. Optional `analyses` is an array and preserves multiple candidate analyses per word.

Canonical JSON is an array of records with `occurrenceId`, `canonicalKey`, coordinates, and `token` (or `sourceText`). Example:

```json
[
  {"sourceRecordKey":"sample-1","location":"1:1:1","token":"بِسْمِ","analyses":[{"partOfSpeech":"N"},{"partOfSpeech":"PREP"}]}
]
```

Run from the repository root:

```bash
node packages/morphology/src/adapter.mjs --source /path/to/source.json --canonical /path/to/canonical.json --report data/reports/morphology-alignment.json
```

The report is created with exclusive file creation (it will not overwrite an existing report). Exit code `0` means every source record matched; `1` means one or more records need review; `2` means invalid inputs or invocation. No command in this package writes morphology records to PostgreSQL.
