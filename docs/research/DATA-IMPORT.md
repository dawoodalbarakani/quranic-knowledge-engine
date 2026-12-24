# Initial Dataset Import (P1)

## Supplied archives
Two archives are supplied by the project owner:
1. Verse-level Uthmani JSON keyed by surah:ayah.
2. Word-level Uthmani JSON keyed by surah:ayah:position.

Observed shape:
- Verse record: id, verse_key, surah, ayah, text.
- Word record: id, surah, ayah, word, location, text.

Observed validation facts from local inspection:
- 6,236 verse records and 114 distinct surahs.
- 83,668 word records and 6,236 distinct verse keys.
- Every word key agrees with its location/surah/ayah/word fields in the inspected archive.
- 6,236 word records contain numeric-only text, one per verse in this dataset; preserve these as source records and classify for review rather than discarding.
- 199 word records begin with ۞; preserve the marker exactly.
- Word records are not globally ordered by key, so sort by parsed coordinates for derived views; do not rewrite source order.
- Per-verse word positions are contiguous in the inspected archive.

## Pipeline
1. Copy original ZIP files to data/original with SHA-256 and immutable handling.
2. Extract to data/staging without altering JSON bytes.
3. Parse and validate shape, keys, numeric ranges, uniqueness and coverage.
4. Generate a machine-readable report of anomalies and observed marker patterns.
5. Compare reconstructed word sequences with verse text in a separate diagnostic. Comparison is advisory because tokenization and pause/recitation marks may differ.
6. Import all raw records to staging tables, preserving source keys and text.
7. Promote to canonical tables only after review and explicit import approval.

## Non-goals
- Do not remove numeric tokens.
- Do not strip ۞ or pause signs.
- Do not infer roots or morphology from surface forms.
- Do not auto-correct verse text.
- Do not label a report as a verified canonical Quran edition until source identity, edition and licensing are documented.
