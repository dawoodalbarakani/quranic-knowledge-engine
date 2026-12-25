import { normalizeArabicText } from './qke-validation';

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

const SKIP_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/u;

function foldChar(ch: string): string {
  if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') return 'ا';
  if (ch === 'ؤ') return 'و';
  if (ch === 'ئ') return 'ي';
  if (ch === 'ة') return 'ه';
  return ch.toLowerCase();
}

/**
 * Splits `text` into matched/unmatched segments safely using plain text slicing.
 * When `normalize` is true, diacritics/tatweel/alef variants are ignored during
 * matching while the original Uthmani glyphs and positions remain intact.
 */
export function buildHighlightSegments(
  text: string,
  rawQuery: string,
  options: { normalize?: boolean; mode?: string } = {}
): HighlightSegment[] {
  const query = rawQuery.trim();
  if (!text || !query) return [{ text, matched: false }];

  const normalize = Boolean(options.normalize);
  const mode = options.mode ?? 'contains';

  if (mode === 'exact') {
    const a = normalize ? normalizeArabicText(text) : text;
    const b = normalize ? normalizeArabicText(query) : query;
    return [{ text, matched: a === b }];
  }

  // Build mapped normalized string with original character index bounds
  const nfc = text.normalize('NFC');
  const normChars: string[] = [];
  const origStart: number[] = [];
  const origEnd: number[] = [];
  let i = 0;
  let lastWasSpace = true;

  for (const ch of nfc) {
    const start = i;
    const end = i + ch.length;
    i = end;

    if (normalize) {
      if (SKIP_RE.test(ch)) {
        // Extend previous base character's span so trailing diacritics stay highlighted
        if (origEnd.length > 0 && !lastWasSpace) {
          origEnd[origEnd.length - 1] = end;
        }
        continue;
      }
      if (/\s/u.test(ch)) {
        if (!lastWasSpace) {
          normChars.push(' ');
          origStart.push(start);
          origEnd.push(end);
          lastWasSpace = true;
        }
        continue;
      }
      normChars.push(foldChar(ch));
      origStart.push(start);
      origEnd.push(end);
      lastWasSpace = false;
    } else {
      normChars.push(ch.toLowerCase());
      origStart.push(start);
      origEnd.push(end);
      lastWasSpace = /\s/u.test(ch);
    }
  }

  const hay = normChars.join('');
  const needle = normalize ? normalizeArabicText(query).toLowerCase() : query.toLowerCase();
  if (!needle) return [{ text, matched: false }];

  const ranges: Array<[number, number]> = [];
  let searchFrom = 0;
  while (searchFrom <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, searchFrom);
    if (idx === -1) break;
    const matchEnd = idx + needle.length;
    if (mode === 'word') {
      const beforeOk = idx === 0 || /\s/u.test(hay[idx - 1] ?? '');
      const afterOk = matchEnd === hay.length || /\s/u.test(hay[matchEnd] ?? '');
      if (!beforeOk || !afterOk) {
        searchFrom = idx + 1;
        continue;
      }
    }
    const s = origStart[idx]!;
    const e = origEnd[matchEnd - 1]!;
    if (ranges.length > 0 && s <= ranges[ranges.length - 1]![1]) {
      ranges[ranges.length - 1]![1] = Math.max(ranges[ranges.length - 1]![1], e);
    } else {
      ranges.push([s, e]);
    }
    searchFrom = matchEnd;
  }

  if (ranges.length === 0) return [{ text, matched: false }];

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [s, e] of ranges) {
    if (s > cursor) segments.push({ text: nfc.slice(cursor, s), matched: false });
    segments.push({ text: nfc.slice(s, e), matched: true });
    cursor = e;
  }
  if (cursor < nfc.length) segments.push({ text: nfc.slice(cursor), matched: false });
  return segments;
}
