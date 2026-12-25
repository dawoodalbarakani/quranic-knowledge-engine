const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/gu;
const TATWEEL_RE = /\u0640/gu;

export function normalizeArabic(input: string): string {
  return input
    .normalize('NFC')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(TATWEEL_RE, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ى/gu, 'ي')
    .replace(/ؤ/gu, 'و')
    .replace(/ئ/gu, 'ي')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function tokenizeNormalizedWords(input: string): string[] {
  return normalizeArabic(input)
    .split(/\s+/u)
    .map((t) => t.replace(/[^\p{L}\p{N}]+/gu, ''))
    .filter(Boolean);
}

export function tokenizeOriginalWords(input: string): string[] {
  return input
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
}

export function slugifyPattern(kind: string, patternNormalized: string, suffixHex: string): string {
  const safeKind = kind.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const base = patternNormalized
    .toLowerCase()
    .replace(/[^a-z0-9\s-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 28);
  return `${safeKind}-${base || 'pat'}-${suffixHex.slice(0, 8)}`;
}
