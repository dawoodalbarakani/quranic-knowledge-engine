# Roadmap

- P0 Foundation: repository, workspace, architecture, database baseline, CI, local infrastructure, documentation.
- P1 Quran data: archive intake, schema validation, source checksums, staging, reconciliation report, raw import.
- P2 Search: detailed verse and word search; independent, reviewable collections for verse openings/endings, surah endings and shared opening/ending patterns.
- P3 Linguistics: morphology provenance schema, licensing gates, canonical occurrence identity support, review audit and sourced-analysis API implemented; licensed dataset ingestion and scholarly review remain blocked pending rights clearance and approved data.
- P4 Topics: taxonomy, verse/surah topics, curated multi-surah collections.
- P5 Entities: people, places, groups, time periods, events and mentions.
- P6 Chronology and asbab: multiple sourced schemes/reports and scholarly assessments.
- P7 Knowledge graph and story/event links.
- P8 Readings, rhetoric, similarities and advanced Quranic sciences.
- P9 Tafsir and translations with edition-aware citations.
- P10 Semantic retrieval and constrained research assistant.
- P11 Public API, analytics and export.
- P12 hardening, accessibility, performance and release readiness.

P0/P1/P2 do not include production deployment.

## Execution status (2026-12-24)
- P0 repository, pnpm workspace, documentation, baseline migration, CI and local PostgreSQL/Redis service definitions created on Development.
- Application platform: NestJS 11 + TypeScript API, Next.js 16 App Router web app, shadcn/ui, Tailwind CSS v4 and next-intl (`/ar`, `/en`) implemented as a modular-monolith application shell. PostgreSQL-only persistence through `pg` and parameterized SQL; no ORM.
- P0 migration applied successfully to the Development-local PostgreSQL container; 31 public tables exist.
- P1 source archive structures were inspected from the two user-provided ZIP files in the analysis workspace. A validation report and SHA-256 manifest are committed separately from the archives.
- The original archives were transferred to Development and imported into PostgreSQL staging; see the P1 execution evidence below.
- P2 search projection and API implementation completed on Development; see `docs/ACCEPTANCE-CRITERIA.md` for verified counts and test evidence.
