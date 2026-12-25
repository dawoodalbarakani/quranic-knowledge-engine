import crypto from 'node:crypto';
import { getDb, newUuid, type DbClient, type QkeDb } from './qke-db';
import { isSha256Hex, normalizeArabicText } from './qke-validation';

const MARKER = '۞';
const NUMERIC_ONLY = /^[٠-٩0-9]+$/u;
const VERSE_KEY_RE = /^(\d+):(\d+)$/;
const WORD_KEY_RE = /^(\d+):(\d+):(\d+)$/;
const MAX_REPORT_ITEMS = 50;

export const IMPORTER_VERSION = 'qke-web-importer-1.0.0';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export interface DatasetValidationSummary {
  verseRecords: number;
  wordRecords: number;
  distinctSurahs: number;
  distinctWordVerseKeys: number;
  numericOnlyWordRecords: number;
  markerPrefixRecords: number;
  markerContainingRecords: number;
  maxWordPosition: number;
  nonContiguousVerses: number;
  missingWordVerses: number;
}

export interface DatasetValidationReport {
  ok: boolean;
  summary: DatasetValidationSummary;
  errors: string[];
  warnings: string[];
  policy: {
    sourceRecordsPreserved: true;
    numericOnlyRecordsRemoved: false;
    quranicMarkersRemoved: false;
    textRewritten: false;
    morphologyInferred: false;
  };
}

export function sha256Hex(buffer: Buffer | Uint8Array | string): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function validateQuranDatasets(verses: unknown, words: unknown): DatasetValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  const pushError = (msg: string) => {
    if (errors.length < MAX_REPORT_ITEMS) errors.push(msg);
  };

  if (!isRecord(verses)) pushError('Verse dataset must be a JSON object keyed by surah:ayah.');
  if (!isRecord(words)) pushError('Word dataset must be a JSON object keyed by surah:ayah:position.');
  if (!isRecord(verses) || !isRecord(words)) {
    return {
      ok: false,
      summary: {
        verseRecords: 0,
        wordRecords: 0,
        distinctSurahs: 0,
        distinctWordVerseKeys: 0,
        numericOnlyWordRecords: 0,
        markerPrefixRecords: 0,
        markerContainingRecords: 0,
        maxWordPosition: 0,
        nonContiguousVerses: 0,
        missingWordVerses: 0
      },
      errors,
      warnings,
      policy: {
        sourceRecordsPreserved: true,
        numericOnlyRecordsRemoved: false,
        quranicMarkersRemoved: false,
        textRewritten: false,
        morphologyInferred: false
      }
    };
  }

  const verseEntries = Object.entries(verses);
  const wordEntries = Object.entries(words);
  const verseKeys = new Set<string>();
  const verseIds = new Set<number>();
  const wordIds = new Set<number>();
  const surahs = new Set<number>();
  const groupedWords = new Map<string, number[]>();

  let numericOnlyCount = 0;
  let markerPrefixCount = 0;
  let markerContainingCount = 0;
  let maxPosition = 0;

  if (verseEntries.length === 0) pushError('Verse dataset is empty.');
  if (wordEntries.length === 0) pushError('Word dataset is empty.');

  for (const [key, row] of verseEntries) {
    if (!isRecord(row)) {
      pushError(`Verse ${key} must be an object.`);
      continue;
    }
    const parts = VERSE_KEY_RE.exec(key);
    if (!parts) {
      pushError(`Invalid verse key: ${key}`);
      continue;
    }
    const surah = Number(parts[1]);
    const ayah = Number(parts[2]);
    if (surah < 1 || surah > 114 || ayah < 1) pushError(`Out-of-range verse key: ${key}`);
    if (row.verse_key !== key) pushError(`verse_key mismatch at ${key}`);
    if (Number(row.surah) !== surah || Number(row.ayah) !== ayah) {
      pushError(`Surah/ayah fields mismatch at ${key}`);
    }
    if (!Number.isInteger(row.id) || typeof row.text !== 'string' || !row.text) {
      pushError(`Missing or invalid id/text at ${key}`);
    } else if (verseIds.has(row.id as number)) {
      pushError(`Duplicate verse id: ${row.id}`);
    } else {
      verseIds.add(row.id as number);
    }
    verseKeys.add(key);
    surahs.add(surah);
  }

  for (const [key, row] of wordEntries) {
    if (!isRecord(row)) {
      pushError(`Word record ${key} must be an object.`);
      continue;
    }
    const parts = WORD_KEY_RE.exec(key);
    if (!parts) {
      pushError(`Invalid word key: ${key}`);
      continue;
    }
    const surah = Number(parts[1]);
    const ayah = Number(parts[2]);
    const position = Number(parts[3]);
    const verseKey = `${surah}:${ayah}`;
    if (!verseKeys.has(verseKey)) {
      pushError(`Word ${key} references missing verse ${verseKey}`);
    }
    if (
      row.location !== key ||
      Number(row.surah) !== surah ||
      Number(row.ayah) !== ayah ||
      Number(row.word) !== position
    ) {
      pushError(`Word coordinate fields mismatch at ${key}`);
    }
    if (!Number.isInteger(row.id) || typeof row.text !== 'string' || !row.text) {
      pushError(`Missing or invalid id/text at ${key}`);
    } else if (wordIds.has(row.id as number)) {
      pushError(`Duplicate word record id: ${row.id}`);
    } else {
      wordIds.add(row.id as number);
    }
    let list = groupedWords.get(verseKey);
    if (!list) {
      list = [];
      groupedWords.set(verseKey, list);
    }
    list.push(position);
    if (typeof row.text === 'string') {
      if (NUMERIC_ONLY.test(row.text)) numericOnlyCount += 1;
      if (row.text.startsWith(MARKER)) markerPrefixCount += 1;
      if (row.text.includes(MARKER)) markerContainingCount += 1;
    }
    if (position > maxPosition) maxPosition = position;
  }

  let nonContiguousVerses = 0;
  for (const [verseKey, positions] of groupedWords) {
    positions.sort((a, b) => a - b);
    if (positions.some((value, index) => value !== index + 1)) {
      nonContiguousVerses += 1;
      pushError(`Non-contiguous word positions in ${verseKey}`);
    }
  }

  let missingWordVerses = 0;
  for (const key of verseKeys) {
    if (!groupedWords.has(key)) missingWordVerses += 1;
  }
  if (missingWordVerses > 0) pushError(`Verses without word records: ${missingWordVerses}`);
  if (surahs.size > 0 && surahs.size !== 114) {
    warnings.push(`Expected 114 surahs for full Mushaf; found ${surahs.size}.`);
  }

  return {
    ok: errors.length === 0,
    summary: {
      verseRecords: verseEntries.length,
      wordRecords: wordEntries.length,
      distinctSurahs: surahs.size,
      distinctWordVerseKeys: groupedWords.size,
      numericOnlyWordRecords: numericOnlyCount,
      markerPrefixRecords: markerPrefixCount,
      markerContainingRecords: markerContainingCount,
      maxWordPosition: maxPosition,
      nonContiguousVerses,
      missingWordVerses
    },
    errors,
    warnings,
    policy: {
      sourceRecordsPreserved: true,
      numericOnlyRecordsRemoved: false,
      quranicMarkersRemoved: false,
      textRewritten: false,
      morphologyInferred: false
    }
  };
}

export interface ImportInput {
  versesRaw: Buffer | string;
  wordsRaw: Buffer | string;
  versesFilename: string;
  wordsFilename: string;
  sourceTitle?: string;
  expectedVersesSha256?: string | null;
  expectedWordsSha256?: string | null;
  dryRun?: boolean;
  db?: QkeDb;
}

export interface ImportResult {
  ok: boolean;
  dryRun: boolean;
  idempotentReplay: boolean;
  batchId: string | null;
  status: string;
  sourceFiles: {
    verses: { name: string; sha256: string };
    words: { name: string; sha256: string };
    combinedSha256: string;
  };
  validation: DatasetValidationReport;
  error?: string;
}

async function runBatchInsert(
  client: DbClient,
  table: string,
  columns: readonly string[],
  rows: readonly (readonly unknown[])[],
  batchSize = 200
) {
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const slice = rows.slice(offset, offset + batchSize);
    const params: unknown[] = [];
    const tuples = slice.map((row) => {
      const base = params.length;
      for (const value of row) params.push(value);
      const placeholders = row.map((_, i) => `$${base + i + 1}`).join(',');
      return `(${placeholders})`;
    });
    await client.query(
      `INSERT INTO ${table} (${columns.join(',')}) VALUES ${tuples.join(',')}`,
      params
    );
  }
}

export async function importQuranDatasets(input: ImportInput): Promise<ImportResult> {
  const versesSha = sha256Hex(input.versesRaw);
  const wordsSha = sha256Hex(input.wordsRaw);
  const combinedSha = sha256Hex(versesSha + wordsSha);

  const sourceFiles = {
    verses: { name: input.versesFilename.slice(0, 180) || 'verses.json', sha256: versesSha },
    words: { name: input.wordsFilename.slice(0, 180) || 'words.json', sha256: wordsSha },
    combinedSha256: combinedSha
  };

  const expectedV = input.expectedVersesSha256?.trim().toLowerCase() ?? '';
  const expectedW = input.expectedWordsSha256?.trim().toLowerCase() ?? '';

  if (expectedV && (!isSha256Hex(expectedV) || expectedV !== versesSha)) {
    const empty = validateQuranDatasets(null, null);
    empty.errors = [`Verses SHA-256 mismatch. Computed ${versesSha}, expected ${expectedV || 'valid 64-char hex'}.`];
    return {
      ok: false,
      dryRun: Boolean(input.dryRun),
      idempotentReplay: false,
      batchId: null,
      status: 'checksum_mismatch',
      sourceFiles,
      validation: empty,
      error: empty.errors[0]
    };
  }

  if (expectedW && (!isSha256Hex(expectedW) || expectedW !== wordsSha)) {
    const empty = validateQuranDatasets(null, null);
    empty.errors = [`Words SHA-256 mismatch. Computed ${wordsSha}, expected ${expectedW || 'valid 64-char hex'}.`];
    return {
      ok: false,
      dryRun: Boolean(input.dryRun),
      idempotentReplay: false,
      batchId: null,
      status: 'checksum_mismatch',
      sourceFiles,
      validation: empty,
      error: empty.errors[0]
    };
  }

  let versesParsed: unknown;
  let wordsParsed: unknown;
  try {
    versesParsed = JSON.parse(typeof input.versesRaw === 'string' ? input.versesRaw : Buffer.from(input.versesRaw).toString('utf8'));
  } catch {
    const empty = validateQuranDatasets(null, null);
    empty.errors = ['Verses file is not valid UTF-8 JSON.'];
    return {
      ok: false,
      dryRun: Boolean(input.dryRun),
      idempotentReplay: false,
      batchId: null,
      status: 'invalid_json',
      sourceFiles,
      validation: empty,
      error: empty.errors[0]
    };
  }
  try {
    wordsParsed = JSON.parse(typeof input.wordsRaw === 'string' ? input.wordsRaw : Buffer.from(input.wordsRaw).toString('utf8'));
  } catch {
    const empty = validateQuranDatasets(null, null);
    empty.errors = ['Words file is not valid UTF-8 JSON.'];
    return {
      ok: false,
      dryRun: Boolean(input.dryRun),
      idempotentReplay: false,
      batchId: null,
      status: 'invalid_json',
      sourceFiles,
      validation: empty,
      error: empty.errors[0]
    };
  }

  const validation = validateQuranDatasets(versesParsed, wordsParsed);
  if (!validation.ok) {
    return {
      ok: false,
      dryRun: Boolean(input.dryRun),
      idempotentReplay: false,
      batchId: null,
      status: 'validation_failed',
      sourceFiles,
      validation,
      error: validation.errors[0] ?? 'Validation failed. No database writes were performed.'
    };
  }

  if (input.dryRun) {
    return {
      ok: true,
      dryRun: true,
      idempotentReplay: false,
      batchId: null,
      status: 'validated',
      sourceFiles,
      validation
    };
  }

  const db = input.db ?? getDb();
  const versesObj = versesParsed as Record<string, { id: number; verse_key: string; surah: number; ayah: number; text: string }>;
  const wordsObj = wordsParsed as Record<string, { id: number; location: string; surah: number; ayah: number; word: number; text: string }>;
  const title = (input.sourceTitle?.trim() || 'Supplied Uthmani JSON archives').slice(0, 200);

  return db.withTransaction(async (client) => {
    const existing = await client.query<{ id: string; status: string }>(
      'SELECT id, status FROM import_batches WHERE source_sha256 = $1 LIMIT 1',
      [combinedSha]
    );
    if (existing.rowCount > 0) {
      return {
        ok: true,
        dryRun: false,
        idempotentReplay: true,
        batchId: existing.rows[0]!.id,
        status: existing.rows[0]!.status,
        sourceFiles,
        validation
      };
    }

    const nowIso = new Date().toISOString();
    const sourceId = newUuid();
    const batchId = newUuid();
    const reportJson = JSON.stringify({
      generatedAt: nowIso,
      sourceFiles,
      ...validation
    });

    await client.query(
      `INSERT INTO sources (id, title, license_identifier, created_at)
       VALUES ($1, $2, 'unknown_pending_review', $3)`,
      [sourceId, title, nowIso]
    );

    await client.query(
      `INSERT INTO import_batches (id, source_id, source_filename, source_sha256, importer_version, status, report, created_at)
       VALUES ($1, $2, $3, $4, $5, 'validated', $6, $7)`,
      [
        batchId,
        sourceId,
        `${sourceFiles.verses.name} + ${sourceFiles.words.name}`.slice(0, 380),
        combinedSha,
        IMPORTER_VERSION,
        reportJson,
        nowIso
      ]
    );

    const verseIdByKey = new Map<string, string>();
    const quranVerseRows: (readonly unknown[])[] = [];
    const searchVerseRows: (readonly unknown[])[] = [];

    for (const [key, row] of Object.entries(versesObj)) {
      const verseId = newUuid();
      verseIdByKey.set(key, verseId);
      const surah = Number(row.surah);
      const ayah = Number(row.ayah);
      const normalized = normalizeArabicText(row.text);
      quranVerseRows.push([verseId, surah, ayah, row.text]);
      searchVerseRows.push([batchId, key, surah, ayah, row.text, normalized]);
    }

    await runBatchInsert(
      client,
      'quran_verses',
      ['id', 'surah_number', 'ayah_number', 'text_original'],
      quranVerseRows,
      200
    );
    await runBatchInsert(
      client,
      'qke_search_verse_documents',
      ['import_batch_id', 'source_record_key', 'surah_number', 'ayah_number', 'text_original', 'normalized_text'],
      searchVerseRows,
      150
    );

    const wordOccRows: (readonly unknown[])[] = [];
    const searchWordRows: (readonly unknown[])[] = [];
    for (const [key, row] of Object.entries(wordsObj)) {
      const surah = Number(row.surah);
      const ayah = Number(row.ayah);
      const position = Number(row.word);
      const verseKey = `${surah}:${ayah}`;
      const verseId = verseIdByKey.get(verseKey) ?? null;
      const occId = newUuid();
      const normalized = normalizeArabicText(row.text);
      wordOccRows.push([occId, batchId, key, verseId, position, row.text, key]);
      searchWordRows.push([batchId, key, surah, ayah, position, row.text, normalized]);
    }

    // Keep parameter count well under SQLite's bind-parameter limit (~999 in older builds; Node 22 supports 32766).
    await runBatchInsert(
      client,
      'quran_word_occurrences',
      ['id', 'import_batch_id', 'source_record_key', 'verse_id', 'position', 'source_text', 'canonical_occurrence_key'],
      wordOccRows,
      120
    );
    await runBatchInsert(
      client,
      'qke_search_word_documents',
      ['import_batch_id', 'source_record_key', 'surah_number', 'ayah_number', 'word_position', 'text_original', 'normalized_text'],
      searchWordRows,
      120
    );

    await client.query(
      "UPDATE import_batches SET status = 'imported', completed_at = $1 WHERE id = $2",
      [new Date().toISOString(), batchId]
    );

    return {
      ok: true,
      dryRun: false,
      idempotentReplay: false,
      batchId,
      status: 'imported',
      sourceFiles,
      validation
    };
  });
}
