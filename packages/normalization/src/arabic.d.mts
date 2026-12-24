export interface ArabicNormalizationOptions {
  removeDiacritics?: boolean; normalizeAlef?: boolean; normalizeYa?: boolean;
  joinVocativeYa?: boolean; removeTatweel?: boolean; collapseWhitespace?: boolean;
}
export function normalizeArabic(input: unknown, options?: ArabicNormalizationOptions): string;
export function tokenizeArabic(input: unknown, options?: ArabicNormalizationOptions): string[];
