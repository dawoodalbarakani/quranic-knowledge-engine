export interface WordCoordinate { surah: number; ayah: number; position: number }
export interface CanonicalWord extends WordCoordinate { occurrenceId: string; canonicalKey: string; token: string }
export interface SourceWord extends WordCoordinate { sourceRecordKey: string; token: string }
export type AlignmentResult =
  | { status: 'invalid_source_key'; sourceRecordKey: null }
  | { status: 'duplicate_source_key'; sourceRecordKey: string }
  | { status: 'unmatched_coordinate'; sourceRecordKey: string }
  | { status: 'ambiguous_coordinate'; sourceRecordKey: string; candidateOccurrenceIds: string[] }
  | { status: 'token_mismatch'; sourceRecordKey: string; candidateOccurrenceId: string; sourceToken: string; canonicalToken: string }
  | { status: 'matched'; sourceRecordKey: string; candidateOccurrenceId: string; canonicalKey: string };
export function canonicalOccurrenceKey(input: { editionKey: string } & WordCoordinate): string;
export function normalizeForAlignment(value: unknown): string;
export function alignMorphologyRecords(sourceRows: SourceWord[], canonicalRows: CanonicalWord[]): AlignmentResult[];
export function payloadSha256(value: unknown): string;
