#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const MARKER = '۞';
const NUMERIC_ONLY = /^[٠-٩0-9]+$/u;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--') continue;
    else if (argv[i] === '--help') args.help = true;
    else if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[++i];
  }
  return args;
}

export function validateDatasets(verses, words) {
  const errors = [];
  const warnings = [];
  if (!isObject(verses)) errors.push('Verse dataset must be an object keyed by surah:ayah.');
  if (!isObject(words)) errors.push('Word dataset must be an object keyed by surah:ayah:position.');
  if (!isObject(verses) || !isObject(words)) return { ok: false, errors, warnings };

  const verseEntries = Object.entries(verses);
  const wordEntries = Object.entries(words);
  const verseKeys = new Set();
  const verseIds = new Set();
  const wordIds = new Set();
  const surahs = new Set();
  const groupedWords = new Map();
  let numericOnlyCount = 0;
  let markerPrefixCount = 0;
  let markerContainingCount = 0;
  let maxPosition = 0;

  for (const [key, row] of verseEntries) {
    if (!isObject(row)) { errors.push('Verse ' + key + ' must be an object.'); continue; }
    const parts = /^(\d+):(\d+)$/.exec(key);
    if (!parts) errors.push('Invalid verse key: ' + key);
    const [surah, ayah] = key.split(':').map(Number);
    if (row.verse_key !== key) errors.push('verse_key mismatch at ' + key);
    if (row.surah !== surah || row.ayah !== ayah) errors.push('Surah/ayah fields mismatch at ' + key);
    if (!Number.isInteger(row.id) || typeof row.text !== 'string' || !row.text) errors.push('Missing or invalid id/text at ' + key);
    if (verseIds.has(row.id)) errors.push('Duplicate verse id: ' + row.id);
    verseIds.add(row.id);
    verseKeys.add(key);
    surahs.add(surah);
  }

  for (const [key, row] of wordEntries) {
    if (!isObject(row)) { errors.push('Word record ' + key + ' must be an object.'); continue; }
    const parts = /^(\d+):(\d+):(\d+)$/.exec(key);
    if (!parts) { errors.push('Invalid word key: ' + key); continue; }
    const [surah, ayah, position] = parts.slice(1).map(Number);
    const verseKey = surah + ':' + ayah;
    if (!verseKeys.has(verseKey)) errors.push('Word ' + key + ' references missing verse ' + verseKey);
    if (row.location !== key || Number(row.surah) !== surah || Number(row.ayah) !== ayah || Number(row.word) !== position) {
      errors.push('Word coordinate fields mismatch at ' + key);
    }
    if (!Number.isInteger(row.id) || typeof row.text !== 'string' || !row.text) errors.push('Missing or invalid id/text at ' + key);
    if (wordIds.has(row.id)) errors.push('Duplicate word record id: ' + row.id);
    wordIds.add(row.id);
    if (!groupedWords.has(verseKey)) groupedWords.set(verseKey, []);
    groupedWords.get(verseKey).push(position);
    if (NUMERIC_ONLY.test(row.text)) numericOnlyCount += 1;
    if (row.text.startsWith(MARKER)) markerPrefixCount += 1;
    if (row.text.includes(MARKER)) markerContainingCount += 1;
    maxPosition = Math.max(maxPosition, position);
  }

  let nonContiguousVerses = 0;
  for (const [verseKey, positions] of groupedWords) {
    positions.sort((a, b) => a - b);
    if (positions.some((value, index) => value !== index + 1)) {
      nonContiguousVerses += 1;
      errors.push('Non-contiguous word positions in ' + verseKey);
    }
  }

  const missingWordVerses = [...verseKeys].filter(key => !groupedWords.has(key));
  if (missingWordVerses.length) errors.push('Verses without word records: ' + missingWordVerses.length);
  if (surahs.size !== 114) warnings.push('Expected 114 surahs; found ' + surahs.size + '.');

  return {
    ok: errors.length === 0,
    summary: {
      verseRecords: verseEntries.length, wordRecords: wordEntries.length,
      distinctSurahs: surahs.size, distinctWordVerseKeys: groupedWords.size,
      numericOnlyWordRecords: numericOnlyCount, markerPrefixRecords: markerPrefixCount,
      markerContainingRecords: markerContainingCount, maxWordPosition: maxPosition,
      nonContiguousVerses, missingWordVerses: missingWordVerses.length
    },
    errors, warnings,
    policy: {
      sourceRecordsPreserved: true, numericOnlyRecordsRemoved: false,
      quranicMarkersRemoved: false, textRewritten: false, morphologyInferred: false
    }
  };
}

const args = parseArgs(process.argv.slice(2));
const isMain = process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href;
if (isMain && args.help) {
  console.log('Usage: node scripts/validate-datasets.mjs --verses verses.json --words words.json [--report report.json]');
} else if (isMain) {
  if (!args.verses || !args.words) {
    console.error('Both --verses and --words are required. Use --help.');
    process.exit(2);
  }
  const verses = JSON.parse(fs.readFileSync(args.verses, 'utf8'));
  const words = JSON.parse(fs.readFileSync(args.words, 'utf8'));
  const report = validateDatasets(verses, words);
  const rendered = JSON.stringify({
    generatedAt: new Date().toISOString(),
    inputs: { verses: path.basename(args.verses), words: path.basename(args.words) },
    ...report
  }, null, 2);
  if (args.report) {
    fs.mkdirSync(path.dirname(args.report), { recursive: true });
    fs.writeFileSync(args.report, rendered + '\n');
  }
  console.log(rendered);
  process.exit(report.ok ? 0 : 1);
}
