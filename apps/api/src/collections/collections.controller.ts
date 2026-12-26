import { Controller, Get, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';

@Controller('v1/collections')
export class CollectionsController {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}
  @Get()
  async list() {
    const result = await this.database.query(
      `WITH verse_links AS (
         SELECT collection_id FROM qke_pattern_collection_verses
         UNION ALL SELECT collection_id FROM qke_pattern_collection_qul_verses
       ), verse_counts AS (
         SELECT collection_id,COUNT(*) AS verse_count FROM verse_links GROUP BY collection_id
       )
       SELECT pc.id,pc.slug,pc.title_ar,pc.title_en,pc.description,pc.collection_kind,
              pc.matching_strategy,pc.pattern_original,pc.review_status,pc.parent_collection_id,
              COALESCE(vc.verse_count,0) AS verse_count
       FROM qke_pattern_collections pc
       LEFT JOIN verse_counts vc ON vc.collection_id=pc.id
       WHERE pc.review_status IN ('approved','published')
       ORDER BY pc.parent_collection_id NULLS FIRST,pc.title_ar`
    );
    return { collections: result.rows };
  }
  @Get(':id/verses')
  async verses(@Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.database.query(
      `SELECT v.surah_number,v.ayah_number,v.match_excerpt,v.text_original
       FROM (
         SELECT cv.surah_number,cv.ayah_number,cv.match_excerpt,d.text_original,cv.position
         FROM qke_pattern_collection_verses cv
         JOIN qke_search_verse_documents d USING(import_batch_id,source_record_key)
         WHERE cv.collection_id=$1
         UNION ALL
         SELECT qv.surah_number,qv.ayah_number,qv.match_excerpt,qv.match_excerpt AS text_original,qv.position
         FROM qke_pattern_collection_qul_verses qv WHERE qv.collection_id=$1
       ) v
       WHERE EXISTS (SELECT 1 FROM qke_pattern_collections pc
         WHERE pc.id=$1 AND pc.review_status IN ('approved','published'))
       ORDER BY v.position`, [id]
    );
    return { verses: result.rows };
  }
}
