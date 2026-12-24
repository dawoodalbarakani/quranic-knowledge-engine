# Quranic Knowledge Engine (QKE)

An evidence-first, multilingual Quranic knowledge engine for searching, studying, connecting and reviewing Quranic text and related scholarly data.

**Status:** P0–P2 data/search foundation retained; NestJS API and Next.js bilingual application shell now implemented on Development. This repository is not a production deployment.

## Principles

- Preserve the source Uthmani text as immutable source data.
- Keep text, normalization, morphology, interpretation, chronology and scholarly claims as distinct layers.
- Attach provenance, edition, license and references to imported or curated knowledge.
- Preserve conflicting scholarly reports instead of silently merging them.
- Never present machine-generated analysis as an established scholarly fact.
- Make imports deterministic, repeatable and auditable.

## Stack

Node.js 22+, TypeScript, pnpm workspaces, Turborepo, NestJS 11, Next.js 16 App Router, shadcn/ui, Tailwind CSS v4, next-intl, PostgreSQL 17 only, Redis 7, Docker Compose. Backend persistence uses `pg` and parameterized SQL; no ORM is used.

## Repository map

- apps/api: NestJS TypeScript API
- apps/web: Next.js TypeScript App Router, shadcn/ui and Arabic/English routes
- apps/cli, apps/worker: planned application entry points
- packages/ bounded domain modules and PostgreSQL infrastructure adapter
- database/ SQL migrations and seeds
- data/original/ immutable source archives (not committed by default)
- data/staging/ extracted source files
- data/normalized/ derived import artifacts
- data/reports/ validation and provenance reports
- docs/ architecture, domain, data governance, research and UI/UX design-system documentation
- scripts/ data validation and import utilities
- tests/ automated tests and fixtures

## Local development

Requirements: Node.js 22+, pnpm 10+, Docker. PostgreSQL is required for both development and production; SQLite and Drizzle ORM are not used.

    pnpm install
    cp .env.example .env
    docker compose up -d postgres redis
    pnpm test
    pnpm typecheck
    pnpm lint
    pnpm dev

The API listens on `http://localhost:3000`; the web application listens on `http://localhost:3001` and is available at `/ar` and `/en`. Set `DATABASE_URL` in `.env` to the PostgreSQL service published at `127.0.0.1:15432`.

Validate extracted JSON files:

    node scripts/validate-datasets.mjs --verses data/staging/verses.json --words data/staging/words.json --report data/reports/validation-report.json

The validator reports source facts and mismatches. It does not rewrite Quranic text, infer roots, remove markers, or silently classify tokens.

## Data input contract

The initial verse dataset is a JSON object keyed by surah:ayah with id, verse_key, surah, ayah, and text.

The initial word dataset is a JSON object keyed by surah:ayah:position with id, surah, ayah, word, location, and text.

All raw records are retained during validation. In particular, a word record whose text is numeric (e.g. an ayah-number glyph), or begins with a Quranic marker such as ۞, is not silently discarded or treated as an ordinary lexical token.

## Documentation

- docs/architecture/ARCHITECTURE.md
- docs/database/DATABASE-DESIGN.md
- docs/research/DATA-IMPORT.md
- docs/sources/SOURCE-POLICY.md
- docs/ROADMAP.md
