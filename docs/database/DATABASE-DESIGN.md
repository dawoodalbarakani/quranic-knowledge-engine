# Database Design v1

PostgreSQL is the authoritative store. UUIDs identify editorial and source entities; canonical Quran locations use stable surah/ayah/word coordinates.

## Core tables
- quran_surahs: canonical surah number and multilingual names.
- quran_verses: canonical verse key and location.
- quran_text_sources / quran_text_editions: source and edition metadata.
- quran_verse_texts: immutable text by verse and edition.
- quran_word_occurrences: source word records, including every source token.
- quran_token_annotations: editorial classification of tokens (lexical, verse marker, pause mark, unknown), never inferred destructively.

## Knowledge tables
- sources, source_editions, source_references
- knowledge_claims, claim_sources, claim_relations, claim_reviews
- roots, lemmas, lexical_entries, morphology_features, word_analyses, word_analysis_segments
- topics, topic_edges, topic_assignments, thematic_collections, collection_items
- entity_types, entities, entity_names, entity_mentions, relation_predicates, entity_relationships
- chronology_schemes, chronology_claims
- reports, report_chains, report_verse_links, scholarly_assessments
- classifications, classification_assignments

## Integrity
- Unique (surah_number, ayah_number), unique verse_key.
- Unique (verse_id, edition_id) for one canonical text per edition.
- Unique (source_id, source_record_key, import_batch_id) for raw import traceability.
- Foreign keys for all verse and entity references.
- GIN/trigram indexes are added only after correctness and query plans are measured.
- Never encode one disputed chronology or interpretation as a canonical scalar on quran_verses.

## Migration policy
All schema changes are versioned SQL migrations. Destructive migrations require explicit review and a tested backup/restore plan.
