import { Controller, Get, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { DATABASE } from '../database/database.token.js';

@Controller('v1/collections')
export class CollectionsController {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}
  @Get()
  async list() {
    const result = await this.database.query(
      `SELECT id,slug,title_ar,title_en,description,collection_kind,matching_strategy,pattern_original,review_status
       FROM qke_pattern_collections WHERE review_status IN ('approved','published') ORDER BY title_ar`
    );
    return { collections: result.rows };
  }
  @Get(':id/verses')
  async verses(@Param('id', new ParseUUIDPipe()) id: string) {
    const result = await this.database.query(
      `SELECT cv.surah_number,cv.ayah_number,cv.match_excerpt,d.text_original
       FROM qke_pattern_collection_verses cv JOIN qke_search_verse_documents d USING(import_batch_id,source_record_key)
       WHERE cv.collection_id=$1
         AND EXISTS (SELECT 1 FROM qke_pattern_collections pc WHERE pc.id=cv.collection_id AND pc.review_status IN ('approved','published'))
       ORDER BY cv.position`, [id]
    );
    return { verses: result.rows };
  }
}
