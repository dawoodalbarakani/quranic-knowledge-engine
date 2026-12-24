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
