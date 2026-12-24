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
       r.id AS root_id,r.root_text,l.id AS lemma_id,l.lemma_text
       FROM word_analyses wa LEFT JOIN roots r ON r.id=wa.root_id LEFT JOIN lemmas l ON l.id=wa.lemma_id
       WHERE wa.word_occurrence_id=$1
       ORDER BY CASE wa.review_status WHEN 'reviewed' THEN 0 WHEN 'suggested' THEN 1 ELSE 2 END,wa.id`, [occurrenceId]
    );
    return { wordOccurrenceId: occurrenceId, analyses: result.rows };
  }
  @Get('roots/:rootId/occurrences')
  async rootOccurrences(@Param('rootId', new ParseUUIDPipe()) rootId: string) {
    const result = await this.database.query(
      `SELECT root_id,root_text,word_occurrence_id,word_text,word_position,surah_number,ayah_number,part_of_speech,features
       FROM qke_reviewed_root_occurrences WHERE root_id=$1
       ORDER BY surah_number,ayah_number,word_position`, [rootId]
    );
    return { root: result.rows[0]?.root_text ?? null, total: result.rowCount, occurrences: result.rows };
  }
}
