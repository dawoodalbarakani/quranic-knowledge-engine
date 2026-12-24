# Requirements

## Functional
- Search canonical verse text by exact string, phrase and token.
- Search ayah beginnings/endings and surah openings/endings.
- Search words by root, lemma and sourced morphological analysis.
- Assign multiple sourced topics to an ayah or surah.
- Build reviewed thematic collections across surahs.
- Model people, groups, places, time periods, events and typed relations.
- Store multiple revelation chronology schemes and asbab reports.
- Expose source citations and claim review status in every knowledge view.
- Support Arabic RTL and English LTR.

## Non-functional
- Preserve imported source text byte-for-byte at intake and character-for-character in canonical source fields.
- Idempotent imports and reproducible reports.
- Parameterized SQL and strict input validation.
- Full provenance for every derived scholarly assertion.
- Testable migrations and backup/restore procedures.
- Accessible responsive UI.
- Modular monolith; no premature microservices.

## Explicit exclusions from P0/P1
- No production deployment.
- No auto-generated scholarly conclusions.
- No unreviewed roots, topics, entity identifications, chronology or asbab data.
