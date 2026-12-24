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
