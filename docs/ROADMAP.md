# Roadmap

- P0 Foundation: repository, workspace, architecture, database baseline, CI, local infrastructure, documentation.
- P1 Quran data: archive intake, schema validation, source checksums, staging, reconciliation report, raw import.
- P2 Search: exact/phrase/token, ayah beginnings/endings, surah openings/endings.
- P3 Linguistics: roots, lemmas, morphology, lexicon and syntax.
- P4 Topics: taxonomy, verse/surah topics, curated multi-surah collections.
- P5 Entities: people, places, groups, time periods, events and mentions.
- P6 Chronology and asbab: multiple sourced schemes/reports and scholarly assessments.
- P7 Knowledge graph and story/event links.
- P8 Readings, rhetoric, similarities and advanced Quranic sciences.
- P9 Tafsir and translations with edition-aware citations.
- P10 Semantic retrieval and constrained research assistant.
- P11 Public API, analytics and export.
- P12 hardening, accessibility, performance and release readiness.

P0/P1 do not include production deployment.

## Execution status (2026-12-24)
- P0 repository, workspace, documentation, baseline migration, CI and local service definitions created on Development.
- P0 migration applied successfully to the Development-local PostgreSQL container; 31 public tables exist.
- P1 source archive structures were inspected from the two user-provided ZIP files in the analysis workspace. A validation report and SHA-256 manifest are committed separately from the archives.
- The original ZIP bytes have not yet been copied into the Development workspace; no raw data rows have been imported into PostgreSQL yet. The next P1 action is archive transfer, then running the repository validator against those exact files and staging the raw rows.
