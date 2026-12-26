import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { PostgresDatabase } from '@qke/database';
import { buildSearchRequest } from '../../../../packages/search/src/search.mjs';
import {
  qulVerseSearchSql,
  qulWordSearchSql,
  qulSurahWordsSql
} from '../../../../packages/search/src/qul-search.mjs';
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
    const sql = qulVerseSearchSql(request);
    const [count, result] = await Promise.all([
      this.database.query(sql.countText, sql.countValues),
      this.database.query(sql.text, sql.values)
    ]);
    return {
      query: request.query, mode: request.mode, normalized: request.normalize,
      pagination: { limit: request.limit, offset: request.offset, total: Number(count.rows[0]?.total ?? 0) },
      results: result.rows
    };
  }

  async words(params: Record<string, string | undefined>) {
    const request = this.request(params);
    const sql = qulWordSearchSql(request);
    const [count, result] = await Promise.all([
      this.database.query(sql.countText, sql.countValues),
      this.database.query(sql.text, sql.values)
    ]);
    return {
      query: request.query, mode: request.mode, normalized: request.normalize,
      pagination: { limit: request.limit, offset: request.offset, total: Number(count.rows[0]?.total ?? 0) },
      results: result.rows
    };
  }

  async verseWords(surah: number, ayah: number) {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
      throw new BadRequestException('Invalid surah or ayah coordinates.');
    }
    const sql = qulSurahWordsSql(surah, ayah);
    const result = await this.database.query(sql.text, sql.values);
    return { surah, ayah, words: result.rows };
  }
}
