import { BadRequestException, Controller, Get, Inject, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';
import { ReviewerAuthGuard } from './reviewer-auth.guard.js';

const REVIEW_STATUSES = new Set(['unreviewed', 'suggested', 'reviewed', 'rejected']);

@Controller('v1/review/morphology')
@UseGuards(ReviewerAuthGuard)
export class MorphologyReviewController {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}

  @Get()
  async queue(@Query('status') status = 'unreviewed', @Query('limit') rawLimit = '50', @Query('offset') rawOffset = '0') {
    if (!REVIEW_STATUSES.has(status)) throw new BadRequestException('Unsupported morphology review status.');
    const limit = Number(rawLimit);
    const offset = Number(rawOffset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
      throw new BadRequestException('limit must be 1..100 and offset must be a non-negative integer.');
    }
    const result = await this.database.query(
      `SELECT wa.id AS analysis_id,wa.word_occurrence_id,wo.canonical_occurrence_key,wo.source_text AS word_text,
       wo.position AS word_position,s.surah_number,s.ayah_number,wa.part_of_speech,wa.features,
       wa.review_status,wa.source_claim_id,wa.source_dataset_id,wa.source_record_key,wa.source_analysis_key,
       wa.source_version,wa.confidence,wa.analysis_payload_sha256,l.lemma_text,r.root_text,
       ds.dataset_key,ds.dataset_version,ds.license_status,src.title AS source_title,
       COALESCE(provenance.citations,'[]'::jsonb) AS citations
       FROM word_analyses wa
       JOIN quran_word_occurrences wo ON wo.id=wa.word_occurrence_id
       JOIN quran_verses s ON s.id=wo.verse_id
       LEFT JOIN lemmas l ON l.id=wa.lemma_id LEFT JOIN roots r ON r.id=wa.root_id
       LEFT JOIN qke_morphology_source_datasets ds ON ds.id=wa.source_dataset_id
       LEFT JOIN sources src ON src.id=ds.source_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('sourceReferenceId',sr.id,'title',csrc.title,'url',csrc.source_url,
           'locator',sr.locator,'chapter',sr.chapter,'section',sr.section,'supportType',cs.support_type,'note',cs.note)
           ORDER BY csrc.title) AS citations
         FROM claim_sources cs JOIN source_references sr ON sr.id=cs.source_reference_id
         JOIN sources csrc ON csrc.id=sr.source_id WHERE cs.claim_id=wa.source_claim_id
       ) provenance ON true
       WHERE wa.review_status=$1
       ORDER BY s.surah_number, s.ayah_number, wo.position, wa.id
       LIMIT $2 OFFSET $3`, [status, limit, offset]
    );
    return { status, pagination: { limit, offset, returned: result.rowCount }, analyses: result.rows };
  }

  @Get(':analysisId/events')
  async events(@Param('analysisId', new ParseUUIDPipe()) analysisId: string) {
    const result = await this.database.query(
      `SELECT id,previous_status,new_status,reviewer_label,rationale,source_reference_id,created_at
       FROM qke_morphology_review_events WHERE analysis_id=$1 ORDER BY created_at DESC,id DESC`, [analysisId]
    );
    return { analysisId, events: result.rows };
  }
}
