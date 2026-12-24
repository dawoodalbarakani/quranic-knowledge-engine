# QKE Architecture

## Context
QKE is a research and discovery platform over Quranic text and carefully sourced knowledge. It is not a tafsir authority and does not replace scholarly judgment.

## Architectural style
- Modular monolith with explicit bounded contexts.
- Clean Architecture: domain -> application ports -> infrastructure adapters.
- Domain packages do not import application or infrastructure packages.
- REST API and worker are delivery mechanisms over shared application use cases.
- PostgreSQL is the system of record; Redis is disposable cache/queue infrastructure.
- No microservices until independently measured scaling or ownership needs justify extraction.

## Bounded contexts
1. Quran Text: surahs, ayahs, immutable text editions, word positions and script metadata.
2. Linguistics: roots, lemmas, morphology, syntax, lexicon and lexical relations.
3. Topics: hierarchical taxonomies, ayah/surah assignments and curated thematic collections.
4. Entities: people, groups, places, time periods, events and mentions.
5. Chronology: revelation-order schemes and sourced chronology claims.
6. Asbab: reports, chains, source references and scholarly assessments.
7. Sources & Evidence: bibliographic sources, editions, references, claims and review workflow.
8. Search: exact, phrase, prefix/suffix, morphological, topical and entity retrieval.
9. Knowledge Graph: typed, sourced relations between entities, verses, topics and events.

## Data boundaries
- Original text is immutable and versioned by source/edition.
- Search-normalized text is a derived projection, never the canonical text.
- Morphological analyses and entity identifications are claims with provenance.
- Multiple competing claims may coexist.
- A claim's review status is distinct from its confidence or source reliability.
- Import batches are idempotent and retain source checksums.

## Runtime topology
React web -> REST API -> application services -> domain ports -> PostgreSQL/Redis adapters.
Worker consumes import/reindex jobs and writes deterministic outputs. CLI supports validation, import planning and diagnostics.

## Security and operations
Use parameterized SQL, least-privilege DB roles, secret-free logs, audit trails for editorial changes, bounded imports, backups and restore tests. Local Docker Compose is development-only. No production deployment is part of P0/P1.
