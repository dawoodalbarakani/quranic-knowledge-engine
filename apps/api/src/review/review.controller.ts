import { BadRequestException, ConflictException, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Body, Req, Query, UseGuards, UnauthorizedException } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';
import { ReviewerAuthGuard } from '../auth/reviewer-auth.guard.js';
import { ReviewerDecisionGuard } from '../auth/reviewer-decision.guard.js';
import type { AuthenticatedReviewer } from '../auth/auth.service.js';

const REVIEW_STATUSES = new Set(['unreviewed', 'suggested', 'reviewed', 'rejected']);
interface ReviewerRequest { reviewer?: AuthenticatedReviewer }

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
      `SELECT id,previous_status,new_status,reviewer_user_id,reviewer_label,rationale,source_reference_id,created_at
       FROM qke_morphology_review_events WHERE analysis_id=$1 ORDER BY created_at DESC,id DESC`, [analysisId]
    );
    return { analysisId, events: result.rows };
  }

  @Post(':analysisId/decision')
  @UseGuards(ReviewerDecisionGuard)
  async decide(
    @Param('analysisId', new ParseUUIDPipe()) analysisId: string,
    @Body() body: { decision?: unknown; rationale?: unknown } | undefined,
    @Req() request: ReviewerRequest
  ) {
    const reviewer = request.reviewer;
    if (!reviewer) throw new UnauthorizedException();
    if (body?.decision !== 'reviewed' && body?.decision !== 'rejected') {
      throw new BadRequestException('decision must be reviewed or rejected.');
    }
    if (typeof body?.rationale !== 'string' || body.rationale.trim().length < 10 || body.rationale.trim().length > 4000) {
      throw new BadRequestException('rationale must contain 10..4000 characters.');
    }
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<{ id: string; review_status: string }>(
        'SELECT id,review_status FROM word_analyses WHERE id=$1 FOR UPDATE', [analysisId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        throw new BadRequestException('Morphology analysis was not found.');
      }
      if (!['unreviewed', 'suggested'].includes(current.rows[0]!.review_status)) {
        await client.query('ROLLBACK');
        throw new ConflictException('This analysis already has a final review decision.');
      }
      await client.query("SELECT set_config('qke.reviewer_user_id',$1,true)", [reviewer.id]);
      const updated = await client.query(
        'UPDATE word_analyses SET review_status=$2,reviewed_at=now(),reviewed_by=$3,review_rationale=$4 WHERE id=$1 RETURNING id,word_occurrence_id,review_status,reviewed_at,reviewed_by,review_rationale',
        [analysisId, body!.decision, reviewer.email, body!.rationale!.trim()]
      );
      await client.query('COMMIT');
      return { analysis: updated.rows[0], reviewer: { id: reviewer.id, email: reviewer.email } };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* transaction may already be closed */ }
      if (error instanceof BadRequestException || error instanceof ConflictException || error instanceof UnauthorizedException) throw error;
      const message = error instanceof Error ? error.message : '';
      if (message.includes('requires a source claim') || message.includes('requires an approved source claim') || message.includes('requires at least one source reference') || message.includes('licensing before review')) {
        throw new ConflictException('This analysis does not yet satisfy the provenance and licensing requirements for approval.');
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
