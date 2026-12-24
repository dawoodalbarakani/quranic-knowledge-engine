import { Controller, Get, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';

@Controller('v1')
export class MorphologyController {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}
  @Get('words/:occurrenceId/analyses')
  async analyses(@Param('occurrenceId', new ParseUUIDPipe()) occurrenceId: string) {
    const result = await this.database.query(
      `SELECT wa.id AS analysis_id,wa.part_of_speech,wa.features,wa.review_status,wa.source_claim_id,
       wa.source_dataset_id,wa.source_record_key,wa.source_analysis_key,wa.source_version,
       wa.confidence,wa.analysis_payload_sha256,wa.reviewed_at,wa.reviewed_by,wa.review_rationale,
       r.id AS root_id,r.root_text,l.id AS lemma_id,l.lemma_text,
       ds.dataset_key,ds.dataset_version,ds.license_status,src.title AS source_title,src.source_url,
       src.license_identifier,src.license_url,COALESCE(provenance.citations,'[]'::jsonb) AS citations
       FROM word_analyses wa LEFT JOIN roots r ON r.id=wa.root_id LEFT JOIN lemmas l ON l.id=wa.lemma_id
       LEFT JOIN qke_morphology_source_datasets ds ON ds.id=wa.source_dataset_id
       LEFT JOIN sources src ON src.id=ds.source_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
           'sourceReferenceId',sr.id,'sourceId',sr.source_id,'title',citation_source.title,
           'url',citation_source.source_url,'locator',sr.locator,'chapter',sr.chapter,
           'section',sr.section,'supportType',cs.support_type,'note',cs.note
         ) ORDER BY citation_source.title) AS citations
         FROM claim_sources cs JOIN source_references sr ON sr.id=cs.source_reference_id
         JOIN sources citation_source ON citation_source.id=sr.source_id
         WHERE cs.claim_id=wa.source_claim_id
       ) provenance ON true
       WHERE wa.word_occurrence_id=$1
       ORDER BY CASE wa.review_status WHEN 'reviewed' THEN 0 WHEN 'suggested' THEN 1 ELSE 2 END,wa.id`, [occurrenceId]
    );
    return { wordOccurrenceId: occurrenceId, analyses: result.rows };
  }
  @Get('roots/:rootId/occurrences')
  async rootOccurrences(@Param('rootId', new ParseUUIDPipe()) rootId: string) {
    const result = await this.database.query(
      `SELECT root_id,root_text,analysis_id,word_occurrence_id,canonical_occurrence_key,
       word_text,word_position,surah_number,ayah_number,part_of_speech,features,
       source_claim_id,source_dataset_id,source_record_key,source_version,confidence
       FROM qke_reviewed_root_occurrences WHERE root_id=$1
       ORDER BY surah_number,ayah_number,word_position,analysis_id`, [rootId]
    );
    return { root: result.rows[0]?.root_text ?? null, total: result.rowCount, occurrences: result.rows };
  }
}
