const numberFormatter = new Intl.NumberFormat('en-US');

/**
 * Deterministic number formatting safe for SSR/CSR hydration across
 * Node small-ICU containers and full-ICU browsers.
 */
export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

/**
 * Deterministic UTC timestamp formatting (YYYY-MM-DD HH:mm UTC) that never
 * drifts between server UTC and client local timezones during hydration.
 */
export function formatDateTimeUtc(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
