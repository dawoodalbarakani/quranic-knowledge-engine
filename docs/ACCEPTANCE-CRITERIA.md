# P0/P1 Acceptance Criteria

## P0
- Public repository exists and has a documented architecture.
- Workspace, Docker Compose, migration baseline, environment example and CI are present.
- No production deployment or production credentials are used.
- SQL schema separates immutable Quran text, sources and knowledge claims.

## P1
- Both supplied JSON structures are supported.
- Validator checks keys, required fields, duplicate IDs, coordinate consistency, verse coverage and contiguous word positions.
- Numeric-only word records and ۞ marker-prefixed records are counted and retained.
- Reports are deterministic apart from generation timestamp.
- Failed validation exits non-zero.
- Unit tests cover valid data, missing verse references, duplicate IDs, coordinate mismatches and marker preservation.
- Raw archives remain unchanged and are not silently rewritten.

## P1 execution evidence (2026-12-24)
- Both supplied ZIP archives are present under data/original/; original archive SHA-256 values match the source manifest.
- Validator passed: 6,236 verse records, 83,668 word records, 114 distinct surahs.
- All 6,236 verse keys have word records; no coordinate mismatches, duplicate IDs, missing verses, or non-contiguous word positions were detected.
- 6,236 numeric-only word records and 199 marker-prefixed records were detected and retained without rewriting.
- PostgreSQL staging contains 6,236 verse rows and 83,668 word rows in import batch 76b98a52-ec6e-4e13-b40a-021eb82e17ee.
- Re-running the same import returned the existing batch (idempotentReplay=true) without creating a duplicate batch.
- This validates structure and ingestion only; it does not establish textual authenticity or scholarly correctness against an independently verified edition.


## P2 Search and pattern collections (2026-12-24)

- Migrations `004_search_collections.sql` and `005_search_projection_version.sql` applied to the Development PostgreSQL database.
- Search-only projections populated from the staged import: 6,236 verse documents and 83,668 word documents. Original staged source text remains unchanged.
- Verse search supports exact whole-verse, phrase, substring and advanced regex modes; word search supports exact token and substring matching. Both accept surah and ayah-range filters, bounded pagination, and optional Arabic normalization.
- The fixed, versioned Arabic search profile removes diacritics and tatweel, normalizes Alef/hamza variants, and joins the common query spelling `يا أيها` to the corresponding Uthmani orthographic token for search only. Projection rows record `normalization_version`; original source text is unchanged.
- API routes implemented: `/health`, `/v1/search`, `/v1/search/words`, `/v1/verses/:surah/:ayah/words`, `/v1/words/:occurrenceId/analyses`, `/v1/roots/:rootId/occurrences`, `/v1/collections`, and `/v1/collections/:id/verses`. Root exploration exposes reviewed analyses only; no unverified roots are fabricated. The current P1 staging import has no canonical word-occurrence IDs or reviewed morphology analyses yet, so word endpoints correctly return null IDs until canonicalization and sourced morphology ingestion are completed.
- Pattern generator currently maintains 4,128 active draft collections with 13,482 verse memberships, plus 385 retired stale candidates (1,520 historical memberships). Types include verse openings, verse endings and surah endings; generated collections remain draft pending scholarly/editorial review. The generator is repeatable and retires stale draft candidates when its generated set changes.
- API smoke test confirmed normalized phrase search for `يا أيها الذين آمنوا` returns matching verse locations and original Uthmani text; word search for `الحمد` returns individual word positions.
- Automated tests: 14 passing; ESLint passed. `pnpm typecheck` exits successfully but currently executes zero package tasks because workspace packages do not yet define typecheck scripts.
- No production deployment was performed.
