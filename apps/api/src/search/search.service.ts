import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { buildSearchRequest, searchSql, searchWordsSql } from '../../../../packages/search/src/search.mjs';
import { DATABASE } from '../database/database.token.js';

@Injectable()
export class SearchService {
  constructor(@Inject(DATABASE) private readonly database: PostgresDatabase) {}

  private request(params: Record<string, string | undefined>) {
    try { return buildSearchRequest(params); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Invalid search request.'); }
  }

  async verses(params: Record<string, string | undefined>) {
    const request = this.request(params);
    const sql = searchSql(request);
    const result = await this.database.query(sql.text, sql.values);
    return {
      query: request.query, mode: request.mode, normalized: request.normalize,
      pagination: { limit: request.limit, offset: request.offset }, results: result.rows
    };
  }

  async words(params: Record<string, string | undefined>) {
    const request = this.request(params);
    const sql = searchWordsSql(request);
    const result = await this.database.query(sql.text, sql.values);
    return {
      query: request.query, mode: request.mode, normalized: request.normalize,
      pagination: { limit: request.limit, offset: request.offset }, results: result.rows
    };
  }

  async verseWords(surah: number, ayah: number) {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
      throw new BadRequestException('Invalid surah or ayah coordinates.');
    }
    const result = await this.database.query(
      `SELECT d.source_record_key,d.word_position,d.text_original,wo.id AS word_occurrence_id,wo.canonical_occurrence_key,wo.canonical_occurrence_key
       FROM qke_search_word_documents d
       LEFT JOIN quran_word_occurrences wo ON wo.import_batch_id=d.import_batch_id AND wo.source_record_key=d.source_record_key
       WHERE d.import_batch_id=(SELECT id FROM import_batches WHERE status='imported' ORDER BY completed_at DESC LIMIT 1)
         AND d.surah_number=$1 AND d.ayah_number=$2 ORDER BY d.word_position`, [surah, ayah]
    );
    return { surah, ayah, words: result.rows };
  }
}
