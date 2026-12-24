export type SearchMode = 'exact' | 'phrase' | 'contains' | 'word';
export interface SearchRequest {
  query: string; mode: SearchMode; limit: number; offset: number; normalize: boolean;
  searchQuery: string; surah: number | null; fromAyah: number | null; toAyah: number | null;
}
export function buildSearchRequest(params: Record<string, string | undefined>): SearchRequest;
export function searchSql(request: SearchRequest): { text: string; values: unknown[] };
export function searchWordsSql(request: SearchRequest): { text: string; values: unknown[] };
