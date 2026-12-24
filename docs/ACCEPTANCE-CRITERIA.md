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
