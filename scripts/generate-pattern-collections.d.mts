export interface GeneratePatternCollectionsOptions {
  databaseUrl?: string;
  maxTokens?: number;
  minOccurrences?: number;
  kindFilter?: 'all' | 'verse_opening' | 'verse_ending' | 'surah_ending';
}
export interface GeneratePatternCollectionsResult {
  source: 'QUL';
  verses: number;
  collections: number;
  collectionItems: number;
  retiredStaleDrafts: number;
  maxTokens: number;
  minOccurrences: number;
  reviewStatus: 'draft';
}
export function buildPatternHierarchy(
  rows: Array<Record<string, unknown>>,
  options?: { maxTokens?: number; minOccurrences?: number; kindFilter?: 'all' | 'verse_opening' | 'verse_ending' | 'surah_ending' }
): Array<{
  key: string; kind: string; strategy: string; pattern: string;
  originalPattern: string; tokenCount: number; rows: Array<Record<string, unknown>>;
  parentKey: string | null;
}>;
export function generatePatternCollections(
  options?: GeneratePatternCollectionsOptions
): Promise<GeneratePatternCollectionsResult>;
