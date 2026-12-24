# Quranic Search, Collections and Word Exploration

## Separate bounded contexts

- **Search** answers user-entered text queries. It does not curate categories or claim linguistic roots.
- **Collections** groups verses by repeatable textual patterns and stores each group's matching rule, original display pattern, normalized pattern, generation version and review status.
- **Morphology** links a word occurrence to one or more sourced analyses, lemmas and roots. The UI may offer a root action only when an analysis supports it; the root page lists reviewed occurrences and retains source claims.

## Search projections

`qke_search_verse_documents` and `qke_search_word_documents` are rebuildable projections over raw staging records. `text_original` preserves the staged source string. `normalized_text` is only for retrieval and is never written into canonical Quran text. The search API uses parameterized SQL and limits page size to 100.

## Search API

- `GET /v1/search?q=...&mode=exact|phrase|contains|word`
- `GET /v1/search/words?q=...&mode=exact|contains`
- Optional `normalize=true`, `surah`, `fromAyah`, `toAyah`, `limit`, and `offset` parameters. Normalized search uses the same fixed, versioned projection rules as the indexed corpus; alternate normalization profiles will require separate projections.

Exact verse mode means the whole verse text; exact word mode means a whole token. Phrase mode searches a contiguous phrase in the verse projection.

## Pattern collections

The generator derives 2–5-token prefixes and suffixes from each verse, and suffix patterns from each surah's final verse. It groups identical normalized patterns while retaining an original display form. Generated collections are always `draft`; no collection becomes public until reviewed and explicitly approved/published. Similarity-based groupings require a separate method and review and are not conflated with exact prefix/suffix matches.

## Word and root navigation

- `GET /v1/verses/:surah/:ayah/words` returns verse word tokens and a linked occurrence ID when canonical word occurrences are available.
- `GET /v1/words/:occurrenceId/analyses` returns candidate analyses and their review status.
- `GET /v1/roots/:rootId/occurrences` returns occurrences only where `word_analyses.review_status='reviewed'`.

No stemming heuristic may assign a root. Ambiguous analyses must remain visible as alternatives with provenance. The supplied P1 dataset has word positions but does not itself establish canonical word-occurrence IDs or morphological roots; the API returns null occurrence IDs until that canonicalization step is approved. Root pages will populate as licensed, sourced morphology data is reviewed and imported.
