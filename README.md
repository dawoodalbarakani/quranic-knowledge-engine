# Quranic Knowledge Engine (QKE)

An evidence-first, multilingual Quranic knowledge engine for searching, studying, connecting and reviewing Quranic text and related scholarly data.

**Status:** P0 foundation and P1 source-data validation in progress. This repository is not a deployed application.

## Principles

- Preserve the source Uthmani text as immutable source data.
- Keep text, normalization, morphology, interpretation, chronology and scholarly claims as distinct layers.
- Attach provenance, edition, license and references to imported or curated knowledge.
- Preserve conflicting scholarly reports instead of silently merging them.
- Never present machine-generated analysis as an established scholarly fact.
- Make imports deterministic, repeatable and auditable.

## Stack

Node.js 22+, TypeScript, pnpm workspaces, Turborepo, PostgreSQL 17, Redis 7, Docker Compose, React + TypeScript UI (later phase), REST/OpenAPI.

## Repository map

- apps/ application entry points (API, web, worker, CLI)
- packages/ bounded domain modules
- database/ SQL migrations and seeds
- data/original/ immutable source archives (not committed by default)
- data/staging/ extracted source files
- data/normalized/ derived import artifacts
- data/reports/ validation and provenance reports
- docs/ architecture, domain, data governance and research documentation
- scripts/ data validation and import utilities
- tests/ automated tests and fixtures

## Local development

Requirements: Node.js 22+, pnpm 10+, Docker.

    pnpm install
    cp .env.example .env
    docker compose up -d postgres redis
    pnpm test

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
