export interface QulSearchRequest {
  searchQuery: string;
  mode: 'exact' | 'phrase' | 'contains' | 'word';
  surah: number | null;
  fromAyah: number | null;
  toAyah: number | null;
  limit: number;
  offset: number;
}
export function qulVerseSearchSql(request: QulSearchRequest): { countText: string; text: string; countValues: unknown[]; values: unknown[] };
export function qulWordSearchSql(request: QulSearchRequest): { countText: string; text: string; countValues: unknown[]; values: unknown[] };
export function qulSurahIndexSql(): { text: string; values: unknown[] };
export function qulSurahVersesSql(surah: number): { text: string; values: unknown[] };
export function qulSurahWordsSql(surah: number, ayah?: number | null): { text: string; values: unknown[] };
export function qulSurahMetadataSql(surah?: number | null): { text: string; values: unknown[] };
