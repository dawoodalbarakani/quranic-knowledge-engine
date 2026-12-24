import fs from 'node:fs';
import path from 'node:path';
import { alignMorphologyRecords, payloadSha256 } from './matching.mjs';

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function coordinateFrom(row, index, kind) {
  const location = typeof row.location === 'string' ? /^(\d+):(\d+):(\d+)$/.exec(row.location) : null;
  const surah = Number(row.surah ?? location?.[1]);
  const ayah = Number(row.ayah ?? location?.[2]);
  const position = Number(row.position ?? row.word_position ?? location?.[3]);
  if (![surah, ayah, position].every(Number.isSafeInteger) || surah < 1 || surah > 114 || ayah < 1 || position < 1) {
    throw new TypeError(`${kind} record ${index} has invalid coordinates; expected surah, ayah, position or location 's:a:w'`);
  }
  return { surah, ayah, position };
}

/** Parse the neutral QKE adapter contract; vendor formats require explicit mapping. */
export function parseSourceRecords(document) {
  const rows = Array.isArray(document) ? document : document?.records;
  if (!Array.isArray(rows)) throw new TypeError('Source JSON must be an array or an object with a records array');
  return rows.map((row, index) => {
    if (!isRecord(row)) throw new TypeError(`Source record ${index} must be an object`);
    const sourceRecordKey = String(row.sourceRecordKey ?? row.recordKey ?? row.id ?? '').trim();
    if (!sourceRecordKey) throw new TypeError(`Source record ${index} is missing sourceRecordKey`);
    const token = row.token ?? row.word ?? row.text;
    if (typeof token !== 'string' || !token.trim()) throw new TypeError(`Source record ${sourceRecordKey} is missing token/word/text`);
    const analyses = row.analyses ?? (row.analysis ? [row.analysis] : []);
    if (!Array.isArray(analyses) || analyses.some(item => !isRecord(item))) throw new TypeError(`Source record ${sourceRecordKey} analyses must be an array of objects`);
    return { sourceRecordKey, ...coordinateFrom(row, index, 'Source'), token, analyses };
  });
}

export function parseCanonicalRecords(document) {
  if (!Array.isArray(document)) throw new TypeError('Canonical JSON must be an array of word occurrence records');
  return document.map((row, index) => {
    if (!isRecord(row) || typeof row.occurrenceId !== 'string' || !row.occurrenceId || typeof row.canonicalKey !== 'string' || !row.canonicalKey) {
      throw new TypeError(`Canonical record ${index} requires occurrenceId and canonicalKey`);
    }
    const token = row.token ?? row.sourceText;
    if (typeof token !== 'string' || !token.trim()) throw new TypeError(`Canonical record ${index} is missing token/sourceText`);
    return { occurrenceId: row.occurrenceId, canonicalKey: row.canonicalKey, ...coordinateFrom(row, index, 'Canonical'), token };
  });
}

export function createAlignmentReport(sourceRows, canonicalRows, metadata = {}) {
  const results = alignMorphologyRecords(sourceRows, canonicalRows);
  const counts = Object.fromEntries(['matched', 'unmatched_coordinate', 'ambiguous_coordinate', 'token_mismatch', 'duplicate_source_key', 'invalid_source_key'].map(status => [status, results.filter(row => row.status === status).length]));
  const report = {
    reportVersion: 'qke-morphology-alignment-1',
    generatedAt: new Date().toISOString(),
    policy: { importPerformed: false, analysesPersisted: false, rootsInferred: false, approximateMatching: false },
    metadata,
    sourceRecordCount: sourceRows.length,
    canonicalRecordCount: canonicalRows.length,
    counts,
    sourcePayloadSha256: payloadSha256(sourceRows),
    results,
  };
  return report;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item === '--help' || item === '-h') args.help = true;
    else if (item.startsWith('--')) args[item.slice(2)] = argv[++i];
    else throw new TypeError(`Unexpected argument: ${item}`);
  }
  return args;
}

const isMain = process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href;
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log('Usage: node packages/morphology/src/adapter.mjs --source source.json --canonical canonical.json [--report data/reports/morphology-alignment.json]');
      console.log('Input is the neutral QKE adapter contract, not a claim of direct QuranMorph file compatibility. This command only reports alignment; it never imports data.');
      process.exit(0);
    }
    if (!args.source || !args.canonical) throw new TypeError('Both --source and --canonical are required');
    const sourcePath = path.resolve(args.source);
    const canonicalPath = path.resolve(args.canonical);
    const sourceRows = parseSourceRecords(JSON.parse(fs.readFileSync(sourcePath, 'utf8')));
    const canonicalRows = parseCanonicalRecords(JSON.parse(fs.readFileSync(canonicalPath, 'utf8')));
    const report = createAlignmentReport(sourceRows, canonicalRows, { sourceFile: path.basename(sourcePath), canonicalFile: path.basename(canonicalPath) });
    const rendered = JSON.stringify(report, null, 2) + '\n';
    if (args.report) {
      const reportPath = path.resolve(args.report);
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, rendered, { flag: 'wx' });
    }
    process.stdout.write(rendered);
    process.exit(report.counts.matched === sourceRows.length ? 0 : 1);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(2);
  }
}
