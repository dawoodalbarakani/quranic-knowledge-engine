# Morphology source and licensing assessment

**Assessment date:** 2026-12-24  
**Decision:** no external morphology dataset is imported by P3 until its rights and the project's distribution model are approved.

## Quranic Arabic Corpus (QAC)

- Official download page identifies morphology dataset version 0.4, copyright Kais Dukes (2011), and GNU Public License terms. The file must be distributed verbatim, the notice retained, and the corpus attributed with a link.
- The official FAQ adds an explicit condition that tagged data is for research only and must not be used commercially. It also says annotation is still undergoing correction.
- **Decision:** do not copy this dataset into the public repository, redistribute it through QKE APIs, or use it as the production dataset for a commercial-capable product without written clarification/permission. The apparent mismatch between the download page's GNU License wording and FAQ's non-commercial restriction requires rights-holder clarification.

Official sources:
- https://corpus.quran.com/download/
- https://corpus.quran.com/faq.jsp
- https://corpus.quran.com/license.jsp

## QuranMorph (SinaLab, Birzeit University) — preferred candidate for lemma/POS

- SinaLab's official resource catalogue lists its Quran corpus under **CC-BY-4.0**. The official project page describes word-level lemma linkage to Qabas and part-of-speech annotation.
- The 2025 paper reports 77,429 word tokens across 6,235 verses, 19,009 unique words and 4,616 unique lemmas. It says three expert linguists manually performed lemmatization and POS tagging, using a 40-tag SAMA/Qabas tagset. The documented location format is chapter:verse:word (for example `1:1:1`), which is promising for alignment with QKE coordinates.
- The official download form says the Free Edition is available only to users affiliated with a recognized company, university or institution, requires an official organizational email, and is not licensed to unaffiliated individuals. No download was attempted and no form was submitted.
- SinaLab lists the Qabas lexicon separately under CC-BY-ND-4.0. Since QuranMorph uses Qabas lemmas, obtain written clarification on whether the lemma identifiers/strings included in the QuranMorph corpus are fully covered by the corpus's CC-BY-4.0 grant and whether any Qabas-derived material has separate restrictions. Do not import Qabas definitions or lexicon records under the QuranMorph license by assumption.
- The paper documents lemmatization and POS tags; it does not establish that the downloadable corpus contains a complete, authoritative root assignment for every word. Treat roots as a separate sourced annotation.
- Its published counts (6,235 verses and 77,429 words) differ from QKE's staged source counts (6,236 verses and 83,668 word/token records). The paper says its data uses whole-word coordinates rather than clitic positions. An importer must therefore perform a full coordinate and text alignment report, preserve unmatched tokens, and never infer matches by approximate spelling alone.

Official sources:
- https://sina.birzeit.edu/resources/ (Quran Corpus listed as CC-BY-4.0; Qabas separately listed as CC-BY-ND-4.0)
- https://sina.birzeit.edu/quran/ (corpus description and download entry)
- https://jarrar.info/publications/AHJ25.pdf (QuranMorph paper, 2025)
- https://docs.google.com/forms/d/e/1FAIpQLSfBEVT0BWhWhMPtAqGonBjc2uvgcMhSxzRJd44FhUDgb-rOsQ/viewform (official download/access form)

**Decision:** preferred candidate for a future lemma/POS import, subject to institutional access, a review of the delivered edition/notice, clarification of Qabas-derived fields, checksum capture and exact alignment validation. It is not a root dataset. No data is imported yet.

## Quran Foundation APIs

- Developer terms last updated 2026-11-20 permit display within an end-user application under conditions.
- Raw content and derived materials that reproduce or permit reconstruction of source content remain restricted from redistribution; scraping/indexing outside API responses is prohibited.
- Ordinary API responses may not be stored longer than one week. Content Sync resources require refresh at least every seven days when connectivity permits.
- The terms also prohibit using content to train, fine-tune, or evaluate AI models.
- **Decision:** not a suitable source for importing into QKE's independent morphology database or exposing as a public data API. A future end-user integration would require a separate compliant design and legal review.

Official source: https://api-docs.quran.foundation/legal/developer-terms/

## Tanzil

Tanzil's published text terms allow verbatim copying/distribution with attribution, a link to Tanzil, and preservation of the notice; modification is not allowed. This is a text-source license, not a license for morphological annotations. Existing QKE text archives still have an unresolved source/edition provenance record, so this assessment does not retroactively certify them.

Official source: https://tanzil.net/docs/Text_License

## P3 ingestion gate

A source dataset must have all of the following before ingestion:

1. Identified rights holder and exact edition/version.
2. A saved copy or stable URL of the applicable license/terms and retrieval date.
3. Explicit approval for commercial use where QKE may be commercial.
4. Explicit permission for storage, modification/normalization, and redistribution through the public API where required.
5. A verified checksum and source record key scheme.
6. A documented scholarly review policy that preserves alternative analyses and source disagreements.

Until then, the morphology schema and API remain empty-by-default. No root or lemma is inferred from token spelling.
