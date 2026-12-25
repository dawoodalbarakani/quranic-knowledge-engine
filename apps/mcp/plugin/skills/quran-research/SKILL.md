---
name: quran-research
description: Query Midad Quranic Knowledge Engine faithfully for exact Uthmani verses, word positions, and verified morphology.
---

# Verified Quran Research

1. Always verify verses using `quran_get_ayah`, `search_verses`, or `search_words` before quoting any Quranic text.
2. Never paraphrase or invent Arabic diacritics; copy `text_original` verbatim and cite exact `surah:ayah` coordinates.
3. For word morphology, call `quran_get_word_analysis`. If no reviewed analysis exists in the database, state honestly that no verified analysis is indexed yet—never fabricate roots or lemmas.
4. Report exact totals returned by `search_verses` or `search_words` and keep pagination bounds clear.
