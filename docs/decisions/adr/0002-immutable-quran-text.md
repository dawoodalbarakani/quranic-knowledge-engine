# ADR-0002: Immutable, edition-aware Quran text

Status: Accepted

Decision: Store supplied text verbatim as source-edition records. All normalization and search projections are separate, reproducible derived data.

Reasons: Text integrity, source attribution, comparison across editions and prevention of accidental orthographic changes.

Consequences: Every verse text points to a source edition; normalized text is never substituted for canonical display text.
