import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/lib/qke-auth';
import { getDb } from '@/lib/qke-db';

export const dynamic = 'force-dynamic';

const ALLOWED_STATUSES = new Set(['unreviewed', 'suggested', 'reviewed', 'rejected']);

interface CitationRow {
  claim_id: string;
  source_reference_id: string;
  title: string;
  source_url: string | null;
  locator: string | null;
  chapter: string | null;
  section: string | null;
  support_type: string;
  note: string | null;
}

export async function GET(request: Request) {
  const reviewer = await authenticateBearer(request);
  if (!reviewer) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!reviewer.permissions.includes('qke.morphology.review.read')) {
    return NextResponse.json({ error: 'Missing required permission.' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const statusParam = (searchParams.get('status') ?? 'unreviewed').trim().toLowerCase();
  if (!ALLOWED_STATUSES.has(statusParam)) {
    return NextResponse.json({ error: 'Invalid review status.' }, { status: 400 });
  }
  const limitRaw = Number.parseInt(searchParams.get('limit') ?? '50', 10);
  const offsetRaw = Number.parseInt(searchParams.get('offset') ?? '0', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;
  const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;

  try {
    const db = getDb();
    const result = await db.query<{
      analysis_id: string;
      word_occurrence_id: string;
      canonical_occurrence_key: string | null;
      word_text: string;
      word_position: number;
      surah_number: number;
      ayah_number: number;
      part_of_speech: string | null;
      features: unknown;
      review_status: string;
      source_claim_id: string | null;
      source_dataset_id: string | null;
      source_record_key: string | null;
      source_analysis_key: string | null;
      source_version: string | null;
      confidence: number | string | null;
      analysis_payload_sha256: string | null;
      lemma_text: string | null;
      root_text: string | null;
      dataset_key: string | null;
      dataset_version: string | null;
      license_status: string | null;
      source_title: string | null;
    }>(
      `SELECT wa.id AS analysis_id,
              wa.word_occurrence_id,
              wo.canonical_occurrence_key,
              wo.source_text AS word_text,
              wo.position AS word_position,
              COALESCE(v.surah_number, 0) AS surah_number,
              COALESCE(v.ayah_number, 0) AS ayah_number,
              wa.part_of_speech,
              wa.features,
              wa.review_status,
              wa.source_claim_id,
              wa.source_dataset_id,
              wa.source_record_key,
              wa.source_analysis_key,
              wa.source_version,
              wa.confidence,
              wa.analysis_payload_sha256,
              l.lemma_text,
              r.root_text,
              ds.dataset_key,
              ds.dataset_version,
              ds.license_status,
              src.title AS source_title
       FROM word_analyses wa
       JOIN quran_word_occurrences wo ON wo.id = wa.word_occurrence_id
       LEFT JOIN quran_verses v ON v.id = wo.verse_id
       LEFT JOIN lemmas l ON l.id = wa.lemma_id
       LEFT JOIN roots r ON r.id = wa.root_id
       LEFT JOIN qke_morphology_source_datasets ds ON ds.id = wa.source_dataset_id
       LEFT JOIN sources src ON src.id = ds.source_id
       WHERE wa.review_status = $1
       ORDER BY surah_number ASC, ayah_number ASC, word_position ASC, wa.id ASC
       LIMIT $2 OFFSET $3`,
      [statusParam, limit, offset]
    );

    const claimIds = [...new Set(result.rows.map((r) => r.source_claim_id).filter((id): id is string => Boolean(id)))];
    const citationsByClaim = new Map<string, Array<{
      sourceReferenceId: string;
      title: string;
      url: string | null;
      locator: string | null;
      chapter: string | null;
      section: string | null;
      supportType: string;
      note: string | null;
    }>>();

    if (claimIds.length > 0) {
      const placeholders = claimIds.map((_, idx) => `$${idx + 1}`).join(', ');
      const citRes = await db.query<CitationRow>(
        `SELECT cs.claim_id,
                sr.id AS source_reference_id,
                src.title,
                src.source_url,
                sr.locator,
                sr.chapter,
                sr.section,
                cs.support_type,
                cs.note
         FROM claim_sources cs
         JOIN source_references sr ON sr.id = cs.source_reference_id
         JOIN sources src ON src.id = sr.source_id
         WHERE cs.claim_id IN (${placeholders})`,
        claimIds
      );
      for (const row of citRes.rows) {
        const list = citationsByClaim.get(row.claim_id) ?? [];
        list.push({
          sourceReferenceId: row.source_reference_id,
          title: row.title,
          url: row.source_url,
          locator: row.locator,
          chapter: row.chapter,
          section: row.section,
          supportType: row.support_type,
          note: row.note
        });
        citationsByClaim.set(row.claim_id, list);
      }
    }

    const analyses = result.rows.map((row) => {
      let features = row.features;
      if (typeof features === 'string') {
        try {
          features = JSON.parse(features) as Record<string, unknown>;
        } catch {
          features = null;
        }
      }
      return {
        ...row,
        features,
        citations: row.source_claim_id ? (citationsByClaim.get(row.source_claim_id) ?? []) : []
      };
    });

    return NextResponse.json(
      { analyses, status: statusParam, pagination: { limit, offset } },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: 'Could not load morphology review queue.' }, { status: 500 });
  }
}
