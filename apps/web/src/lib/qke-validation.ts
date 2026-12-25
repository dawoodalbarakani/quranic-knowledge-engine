const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATASET_KEY_RE = /^[a-zA-Z0-9._-]+$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function isDatasetKey(value: string): boolean {
  return value.length >= 2 && value.length <= 120 && DATASET_KEY_RE.test(value);
}

export function isSha256Hex(value: string): boolean {
  return SHA256_RE.test(value);
}

export function parseHttpsUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeArabicText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ؤ/gu, 'و')
    .replace(/ئ/gu, 'ي')
    .replace(/ة/gu, 'ه')
    .replace(/\u0640/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}
