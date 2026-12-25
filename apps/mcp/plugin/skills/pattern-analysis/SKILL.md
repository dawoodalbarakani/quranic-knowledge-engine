---
name: pattern-analysis
description: Discover, analyze, draft, and enhance Quranic pattern collections deterministically using Midad MCP tools.
---

# Pattern Discovery & Analysis

1. Use `collections_analyze_candidates` first to preview real n-gram occurrences (`verse_opening`, `verse_ending`, `surah_ending`) without mutating the database.
2. Persist approved candidate scans as drafts via `collections_generate_drafts`. Published collections are preserved.
3. Create custom phrase collections via `collections_create` (zero-match patterns are rejected).
4. Enhance metadata with `collections_update` and request publication/rejection/deletion via `collections_set_status` / `collections_delete` (requires confirmation).
