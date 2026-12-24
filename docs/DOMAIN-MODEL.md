# Domain Model

## Core aggregates
- Surah and Verse: canonical coordinates; verse text belongs to an edition.
- Text Edition: source, script, reading metadata and license.
- Word Occurrence: source position and exact source token, including non-lexical markers.
- Knowledge Claim: sourced statement about a subject/predicate/object with review state.
- Topic and Topic Assignment: hierarchical concept and sourced relation to a target.
- Entity: typed person/group/place/time/event/concept with names and claims.
- Report: a sourced report that may link to one or more verses.
- Chronology Scheme: one attributed ordering model; claims never overwrite another scheme.

## Key distinction
A mention is a textual occurrence. An entity identification is a scholarly claim. The system must not equate the two without evidence.

## Status vocabulary
Draft, under review, approved, rejected and superseded are workflow states, not truth scores.
