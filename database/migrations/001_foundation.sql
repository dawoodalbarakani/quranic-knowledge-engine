BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS qke_schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE quran_surahs (
  surah_number smallint PRIMARY KEY CHECK (surah_number BETWEEN 1 AND 114),
  name_ar text NOT NULL, name_en text,
  revelation_type text CHECK (revelation_type IN ('meccan','medinan','disputed','unknown')),
  verse_count smallint NOT NULL CHECK (verse_count > 0), metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE quran_verses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  surah_number smallint NOT NULL REFERENCES quran_surahs(surah_number),
  ayah_number smallint NOT NULL CHECK (ayah_number > 0),
  verse_key text GENERATED ALWAYS AS (surah_number::text || ':' || ayah_number::text) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (surah_number, ayah_number), UNIQUE (verse_key)
);
CREATE TABLE sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL,
  author_or_organization text, source_type text NOT NULL, source_url text,
  license_identifier text, license_url text, edition text, version text,
  publication_date date, retrieved_at timestamptz, checksum_sha256 char(64),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE source_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid NOT NULL REFERENCES sources(id),
  volume text, page text, chapter text, section text, locator text, quotation text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE quran_text_editions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid NOT NULL REFERENCES sources(id),
  edition_key text NOT NULL, script_type text NOT NULL, reading_name text,
  is_primary_display boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, edition_key)
);
CREATE TABLE quran_verse_texts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), verse_id uuid NOT NULL REFERENCES quran_verses(id),
  edition_id uuid NOT NULL REFERENCES quran_text_editions(id), text_original text NOT NULL,
  text_normalized text, normalization_version text, source_record_key text NOT NULL,
  UNIQUE (verse_id, edition_id), UNIQUE (edition_id, source_record_key)
);
CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid REFERENCES sources(id),
  source_filename text NOT NULL, source_sha256 char(64) NOT NULL, importer_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('received','validated','rejected','imported')),
  report jsonb NOT NULL DEFAULT '{}'::jsonb, started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE TABLE quran_word_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), verse_id uuid NOT NULL REFERENCES quran_verses(id),
  edition_id uuid NOT NULL REFERENCES quran_text_editions(id), position smallint NOT NULL CHECK (position > 0),
  source_record_key text NOT NULL, source_record_id bigint, source_text text NOT NULL,
  token_kind text NOT NULL DEFAULT 'unclassified'
    CHECK (token_kind IN ('unclassified','lexical_candidate','numeric_marker','recitation_marker','mixed_marker_and_text','other_marker')),
  import_batch_id uuid NOT NULL REFERENCES import_batches(id), source_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (verse_id, edition_id, position, import_batch_id),
  UNIQUE (edition_id, source_record_key, import_batch_id)
);
CREATE TABLE knowledge_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_type text NOT NULL, subject_id uuid,
  predicate text NOT NULL, object_type text, object_id uuid, object_value jsonb,
  claim_kind text NOT NULL, methodology text, confidence numeric(5,4) CHECK (confidence BETWEEN 0 AND 1),
  review_status text NOT NULL DEFAULT 'draft'
    CHECK (review_status IN ('draft','under_review','approved','rejected','superseded')),
  valid_from date, valid_to date, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (object_id IS NOT NULL OR object_value IS NOT NULL)
);
CREATE TABLE claim_sources (
  claim_id uuid NOT NULL REFERENCES knowledge_claims(id) ON DELETE CASCADE,
  source_reference_id uuid NOT NULL REFERENCES source_references(id),
  support_type text NOT NULL CHECK (support_type IN ('supports','contradicts','contextualizes','quotes')),
  note text, PRIMARY KEY (claim_id, source_reference_id, support_type)
);
CREATE TABLE claim_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), claim_id uuid NOT NULL REFERENCES knowledge_claims(id),
  reviewer_label text NOT NULL, decision text NOT NULL CHECK (decision IN ('approve','reject','request_changes','comment')),
  rationale text NOT NULL, reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE roots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), root_text text NOT NULL, root_length smallint NOT NULL,
  language text NOT NULL DEFAULT 'ar', source_claim_id uuid REFERENCES knowledge_claims(id),
  UNIQUE (root_text, language)
);
CREATE TABLE lemmas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lemma_text text NOT NULL, language text NOT NULL DEFAULT 'ar',
  gloss jsonb NOT NULL DEFAULT '{}'::jsonb, source_claim_id uuid REFERENCES knowledge_claims(id)
);
CREATE TABLE lexical_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lemma_id uuid REFERENCES lemmas(id),
  root_id uuid REFERENCES roots(id), definition text, source_claim_id uuid REFERENCES knowledge_claims(id)
);
CREATE TABLE word_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), word_occurrence_id uuid NOT NULL REFERENCES quran_word_occurrences(id),
  lemma_id uuid REFERENCES lemmas(id), root_id uuid REFERENCES roots(id), part_of_speech text,
  features jsonb NOT NULL DEFAULT '{}'::jsonb, source_claim_id uuid REFERENCES knowledge_claims(id),
  review_status text NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed','suggested','reviewed','rejected'))
);
CREATE TABLE topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), parent_id uuid REFERENCES topics(id),
  slug text NOT NULL UNIQUE, name_ar text NOT NULL, name_en text, description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired'))
);
CREATE TABLE topic_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), topic_id uuid NOT NULL REFERENCES topics(id),
  target_type text NOT NULL CHECK (target_type IN ('verse','surah','entity','event','collection')),
  target_id uuid NOT NULL, relation_type text NOT NULL DEFAULT 'discusses',
  claim_id uuid NOT NULL REFERENCES knowledge_claims(id),
  UNIQUE (topic_id, target_type, target_id, relation_type, claim_id)
);
CREATE TABLE thematic_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE,
  title_ar text NOT NULL, title_en text, description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','under_review','published','retired'))
);
CREATE TABLE collection_items (
  collection_id uuid NOT NULL REFERENCES thematic_collections(id) ON DELETE CASCADE,
  verse_id uuid NOT NULL REFERENCES quran_verses(id), position integer NOT NULL CHECK (position > 0),
  annotation text, claim_id uuid REFERENCES knowledge_claims(id),
  PRIMARY KEY (collection_id, verse_id), UNIQUE (collection_id, position)
);
CREATE TABLE entity_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type_key text NOT NULL UNIQUE, name_ar text NOT NULL, name_en text
);
CREATE TABLE entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_type_id uuid NOT NULL REFERENCES entity_types(id),
  canonical_name text NOT NULL, description text,
  authority_status text NOT NULL DEFAULT 'proposed' CHECK (authority_status IN ('proposed','reviewed','approved','disputed','retired'))
);
CREATE TABLE entity_names (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  name text NOT NULL, language text NOT NULL DEFAULT 'ar', name_type text NOT NULL DEFAULT 'alternate',
  claim_id uuid REFERENCES knowledge_claims(id)
);
CREATE TABLE entity_mentions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL REFERENCES entities(id),
  verse_id uuid NOT NULL REFERENCES quran_verses(id), word_occurrence_id uuid REFERENCES quran_word_occurrences(id),
  mention_type text NOT NULL, claim_id uuid NOT NULL REFERENCES knowledge_claims(id)
);
CREATE TABLE relation_predicates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), predicate_key text NOT NULL UNIQUE,
  label_ar text NOT NULL, label_en text, inverse_predicate_id uuid REFERENCES relation_predicates(id)
);
CREATE TABLE entity_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_entity_id uuid NOT NULL REFERENCES entities(id),
  predicate_id uuid NOT NULL REFERENCES relation_predicates(id), object_entity_id uuid NOT NULL REFERENCES entities(id),
  claim_id uuid NOT NULL REFERENCES knowledge_claims(id), CHECK (subject_entity_id <> object_entity_id)
);
CREATE TABLE chronology_schemes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scheme_key text NOT NULL UNIQUE,
  title text NOT NULL, description text, source_reference_id uuid REFERENCES source_references(id)
);
CREATE TABLE chronology_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scheme_id uuid NOT NULL REFERENCES chronology_schemes(id),
  surah_number smallint NOT NULL REFERENCES quran_surahs(surah_number), claimed_order integer NOT NULL CHECK (claimed_order > 0),
  claim_id uuid NOT NULL REFERENCES knowledge_claims(id), note text
);
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_type text NOT NULL, report_text text,
  source_reference_id uuid NOT NULL REFERENCES source_references(id), metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE report_verse_links (
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE, verse_id uuid NOT NULL REFERENCES quran_verses(id),
  link_type text NOT NULL, claim_id uuid NOT NULL REFERENCES knowledge_claims(id),
  PRIMARY KEY (report_id, verse_id, link_type)
);
CREATE TABLE scholarly_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_id uuid NOT NULL REFERENCES reports(id),
  assessor_label text NOT NULL, assessment_type text NOT NULL, assessment_text text,
  source_reference_id uuid REFERENCES source_references(id), claim_id uuid REFERENCES knowledge_claims(id)
);
CREATE INDEX idx_verses_surah_ayah ON quran_verses(surah_number, ayah_number);
CREATE INDEX idx_word_occurrences_verse_position ON quran_word_occurrences(verse_id, position);
CREATE INDEX idx_word_occurrences_source_batch ON quran_word_occurrences(import_batch_id);
CREATE INDEX idx_claims_subject ON knowledge_claims(subject_type, subject_id);
CREATE INDEX idx_claims_review_status ON knowledge_claims(review_status);
CREATE INDEX idx_topic_assignments_target ON topic_assignments(target_type, target_id);
CREATE INDEX idx_entity_mentions_verse ON entity_mentions(verse_id);
CREATE INDEX idx_chronology_scheme_order ON chronology_claims(scheme_id, claimed_order);
INSERT INTO qke_schema_migrations(version) VALUES ('001_foundation') ON CONFLICT DO NOTHING;
COMMIT;
