import type { AlignmentResult } from './matching.mjs';
export interface SourceAnalysisRecord { [key: string]: unknown }
export interface AdaptedSourceRecord { sourceRecordKey: string; surah: number; ayah: number; position: number; token: string; analyses: SourceAnalysisRecord[] }
export interface AdaptedCanonicalRecord { occurrenceId: string; canonicalKey: string; surah: number; ayah: number; position: number; token: string }
export function parseSourceRecords(document: unknown): AdaptedSourceRecord[];
export function parseCanonicalRecords(document: unknown): AdaptedCanonicalRecord[];
export function createAlignmentReport(sourceRows: AdaptedSourceRecord[], canonicalRows: AdaptedCanonicalRecord[], metadata?: Record<string, unknown>): { reportVersion: string; generatedAt: string; policy: { importPerformed: false; analysesPersisted: false; rootsInferred: false; approximateMatching: false }; metadata: Record<string, unknown>; sourceRecordCount: number; canonicalRecordCount: number; counts: Record<string, number>; sourcePayloadSha256: string; results: AlignmentResult[] };
