import { normalizeArabicText } from './qke-validation';

export type CollectionKind =
  | 'verse_opening'
  | 'verse_ending'
  | 'surah_ending'
  | 'opening_and_ending'
  | 'similarity'
  | 'manual';

export type MatchingStrategy = 'prefix' | 'suffix' | 'prefix_and_suffix' | 'similarity' | 'manual';

export type CollectionReviewStatus = 'draft' | 'under_review' | 'approved' | 'published' | 'rejected' | 'retired';

export const COLLECTION_KINDS: CollectionKind[] = [
  'verse_opening',
  'verse_ending',
  'surah_ending',
  'manual'
];

export function collectionKindLabel(kind: string, ar: boolean): string {
  switch (kind) {
    case 'verse_opening':
      return ar ? 'فواتح الآيات' : 'Verse openings';
    case 'verse_ending':
      return ar ? 'خواتيم الآيات' : 'Verse endings';
    case 'surah_ending':
      return ar ? 'خواتيم السور' : 'Surah endings';
    case 'opening_and_ending':
      return ar ? 'فواتح وخواتيم' : 'Openings & endings';
    case 'similarity':
      return ar ? 'التشابه اللفظي' : 'Textual similarity';
    case 'manual':
      return ar ? 'نمط مخصص' : 'Custom pattern';
    default:
      return kind;
  }
}

export function matchingStrategyLabel(strategy: string, ar: boolean): string {
  switch (strategy) {
    case 'prefix':
      return ar ? 'بداية الآية' : 'Prefix match';
    case 'suffix':
      return ar ? 'نهاية الآية' : 'Suffix match';
    case 'prefix_and_suffix':
      return ar ? 'بداية ونهاية' : 'Prefix & suffix';
    case 'similarity':
      return ar ? 'تشابه' : 'Similarity';
    case 'manual':
      return ar ? 'احتواء / يدوي' : 'Contains / manual';
    default:
      return strategy;
  }
}

export function collectionStatusLabel(status: string, ar: boolean): string {
  switch (status) {
    case 'published':
      return ar ? 'منشور' : 'Published';
    case 'approved':
      return ar ? 'معتمد' : 'Approved';
    case 'under_review':
      return ar ? 'قيد المراجعة' : 'Under review';
    case 'rejected':
      return ar ? 'مرفوض' : 'Rejected';
    case 'retired':
      return ar ? 'مؤرشف' : 'Retired';
    default:
      return ar ? 'مسودة' : 'Draft';
  }
}

export function canManageCollections(permissions: readonly string[] | undefined | null): boolean {
  if (!permissions) return false;
  return (
    permissions.includes('qke.quran.import') ||
    permissions.includes('qke.morphology.review.decide')
  );
}

export function tokenizeNormalizedWords(input: string): string[] {
  const norm = normalizeArabicText(input);
  return norm ? norm.split(/\s+/).filter(Boolean) : [];
}

export function tokenizeOriginalWords(input: string): string[] {
  return input.normalize('NFC').trim().split(/\s+/).filter(Boolean);
}

export function isValidCollectionKind(value: string): value is CollectionKind {
  return ['verse_opening', 'verse_ending', 'surah_ending', 'opening_and_ending', 'similarity', 'manual'].includes(value);
}

export function isValidReviewTransitionStatus(value: string): value is CollectionReviewStatus {
  return ['draft', 'under_review', 'approved', 'published', 'rejected'].includes(value);
}
