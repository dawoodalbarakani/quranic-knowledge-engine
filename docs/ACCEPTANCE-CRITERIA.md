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
- Automated tests: 14 passing; ESLint passed. The original Node.js test suite remains green.
- No production deployment was performed.


## Application platform shell (2026-12-24)

- Workspace expanded to pnpm + Turborepo packages with `apps/api`, `apps/web`, `packages/database`, and `packages/shared`; existing Quran data, migrations and search modules were retained.
- Backend: NestJS 11 + TypeScript modular monolith. PostgreSQL is the only database. `packages/database` wraps `pg` with explicit parameterized SQL; no ORM is installed or used.
- Frontend: Next.js 16 App Router + TypeScript + next-intl + shadcn/ui source components (Radix primitives, Tailwind CSS v4, Lucide). Locale routes `/ar` and `/en` set the root document direction to RTL and LTR respectively.
- UI UX Pro Max design direction researched against pinned upstream commit `813772fca40395c162d07851e652ce9f01d1c0f1`; design decisions and provenance are recorded in `docs/design-system/`.
- Implemented pages: bilingual home, detailed verse/word search with match modes and filters, approved pattern collection listing and detail, Quran entry page, word-analysis page and reviewed-root occurrence page. Empty collection/morphology states are explicit; no unreviewed collections or invented roots are presented.
- PostgreSQL Development container is published on `127.0.0.1:15432`; data was preserved across the Compose port mapping update. The API integration smoke test returned HTTP 200 for health, verse search and word search, with results including Al-Fatihah 1:2 for `الحمد`.
- Next.js production build succeeded in an isolated clean build directory. HTTP smoke tests returned 200 for `/ar`, `/en`, `/ar/search`, and `/en/collections`; HTML root tags correctly reported `lang=ar dir=rtl` and `lang=en dir=ltr`.
- `pnpm test`: 14/14 passed. `pnpm typecheck`: 4/4 workspace tasks passed. `pnpm lint`: passed. `@qke/database` and `@qke/api` production TypeScript builds passed.
- The current imported word dataset still has no canonical word-occurrence IDs or reviewed morphology records; root navigation is UI/API-ready but cannot show sourced root links until P3 morphology ingestion is completed.
- No production deployment was performed.


## P3 Morphology foundation (2026-12-24)

- Migration `006_morphology_provenance.sql` applied to the Development PostgreSQL database. It adds source-dataset license records, source-record/version/checksum/confidence fields for analyses, stable canonical occurrence coordinate keys, review-event audit, and a guarded reviewed-analysis state.
- A morphology analysis cannot become `reviewed` unless its knowledge claim is approved, at least one source reference is attached, and any linked dataset has an approved license record with explicit commercial-use and redistribution permission, reviewer attribution and review timestamp.
- The reviewed-root view now requires the approved claim/source-reference gate and an approved license state for linked datasets. Multiple analyses remain representable per word occurrence; source identity is unique only where the source supplies an analysis key.
- Word-analysis API responses include dataset/version/license metadata and structured source citations. Verse-word responses expose the canonical coordinate key when canonical occurrences exist.
- Licensing assessment documents official QAC, Quran Foundation, Tanzil and QuranMorph terms. QuranMorph is the preferred candidate for future lemma/POS import under its listed CC-BY-4.0 terms, but requires institutional download access and clarification of Qabas-derived fields; it does not establish root assignments. No external morphology dataset was downloaded or imported; QAC's official FAQ restricts data use to non-commercial research, while Quran Foundation terms restrict redistribution of raw/derived content and impose sync/storage conditions.
- Current morphology datasets, roots, lemmas and analyses remain empty. This is intentional: P1 staging records do not establish a verified text edition or morphology, and no source has yet passed QKE's commercial/distribution rights gate.
- Database guard tests confirmed that reviewed analyses without a source claim and analyses linked to pending-license datasets are rejected. Current root, lemma, analysis and approved dataset counts remain zero after test cleanup.
- Validation: 19/19 unit tests, four workspace typechecks, ESLint, API TypeScript build and database package build passed. No production deployment.
