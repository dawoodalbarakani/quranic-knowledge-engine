'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlignJustify,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  BookOpenText,
  Check,
  ExternalLink,
  Link2,
  List,
  LogIn,
  Search,
  Trash2,
  Type,
  Upload
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState, PageHeader, StatusAlert } from '@/components/shared';
import { formatNumber } from '@/lib/format';
import type { SurahMeta } from '@/lib/qke-surahs';

export type SurahWithCount = SurahMeta & { indexedAyahs: number };

export type ReaderWord = {
  sourceRecordKey: string;
  position: number;
  text: string;
  occurrenceId: string | null;
};

export type ReaderVerse = {
  sourceRecordKey: string;
  surah: number;
  ayah: number;
  text: string;
  words: ReaderWord[];
};

export type ReaderBookmark = {
  id: string;
  surahNumber: number;
  ayahNumber: number;
  note: string | null;
  createdAt: string;
};

type WordAnalysisItem = {
  analysis_id: string;
  part_of_speech: string | null;
  review_status: string;
  root_id: string | null;
  root_text: string | null;
  lemma_id: string | null;
  lemma_text: string | null;
  dataset_key: string | null;
  dataset_version: string | null;
  license_status: string | null;
  source_title: string | null;
  reviewed_at: string | null;
  review_rationale: string | null;
};

const FONT_SIZE_KEY = 'qke_reader_font_size';
const VIEW_MODE_KEY = 'qke_reader_view_mode';

function bookmarkKey(surah: number, ayah: number) {
  return `${surah}:${ayah}`;
}

export function QuranReader({
  locale,
  surahs,
  totalIndexed,
  initialSurah,
  initialAyah = null,
  initialVerses,
  isAuthenticated = false,
  canImport = false,
  initialBookmarks = []
}: {
  locale: string;
  surahs: SurahWithCount[];
  totalIndexed: number;
  initialSurah: SurahWithCount;
  initialAyah?: number | null;
  initialVerses: ReaderVerse[];
  isAuthenticated?: boolean;
  canImport?: boolean;
  initialBookmarks?: ReaderBookmark[];
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);
  const Arrow = ar ? ArrowLeft : ArrowRight;

  const [surahQuery, setSurahQuery] = useState('');
  const [selectedSurah, setSelectedSurah] = useState<SurahWithCount>(initialSurah);
  const [verses, setVerses] = useState<ReaderVerse[]>(initialVerses);
  const [loadingSurah, setLoadingSurah] = useState(false);
  const [surahError, setSurahError] = useState('');
  const [highlightedAyah, setHighlightedAyah] = useState<number | null>(initialAyah);
  const [copiedAyah, setCopiedAyah] = useState<number | null>(null);

  const [fontSize, setFontSize] = useState<number>(28);
  const [viewMode, setViewMode] = useState<'list' | 'continuous'>('list');

  const [bookmarks, setBookmarks] = useState<ReaderBookmark[]>(initialBookmarks);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [bookmarkBusyKey, setBookmarkBusyKey] = useState<string | null>(null);
  const [bookmarkError, setBookmarkError] = useState('');

  const [selectedWord, setSelectedWord] = useState<{
    surah: number;
    ayah: number;
    word: ReaderWord;
  } | null>(null);
  const [analyses, setAnalyses] = useState<WordAnalysisItem[]>([]);
  const [loadingAnalyses, setLoadingAnalyses] = useState(false);
  const [analysesError, setAnalysesError] = useState('');

  const bookmarksMap = useMemo(() => {
    const map = new Map<string, ReaderBookmark>();
    for (const b of bookmarks) map.set(bookmarkKey(b.surahNumber, b.ayahNumber), b);
    return map;
  }, [bookmarks]);

  const surahByNumber = useMemo(() => {
    const map = new Map<number, SurahWithCount>();
    for (const s of surahs) map.set(s.number, s);
    return map;
  }, [surahs]);

  // Restore saved reader display preferences
  useEffect(() => {
    try {
      const savedSize = Number(localStorage.getItem(FONT_SIZE_KEY));
      if (Number.isFinite(savedSize) && savedSize >= 20 && savedSize <= 44) {
        setFontSize(savedSize);
      }
      const savedView = localStorage.getItem(VIEW_MODE_KEY);
      if (savedView === 'continuous' || savedView === 'list') {
        setViewMode(savedView);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Scroll to deep-linked ayah when verses are rendered
  useEffect(() => {
    if (!highlightedAyah || loadingSurah || verses.length === 0) return;
    const el = document.getElementById(`ayah-${highlightedAyah}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedAyah, loadingSurah, verses.length]);

  const filteredSurahs = useMemo(() => {
    const q = surahQuery.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      (s) =>
        String(s.number).includes(q) ||
        s.nameAr.includes(q) ||
        s.nameEn.toLowerCase().includes(q)
    );
  }, [surahQuery, surahs]);

  function updateReaderUrl(surahNum: number, ayahNum: number | null) {
    const params = new URLSearchParams({ surah: String(surahNum) });
    if (ayahNum) params.set('ayah', String(ayahNum));
    window.history.replaceState(null, '', `/${locale}/quran?${params.toString()}`);
  }

  function handleFontSizeChange(values: number[]) {
    const next = values[0];
    if (!next) return;
    setFontSize(next);
    try {
      localStorage.setItem(FONT_SIZE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  }

  function handleViewModeChange(next: 'list' | 'continuous') {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  async function selectSurah(meta: SurahWithCount, targetAyah: number | null = null) {
    setSelectedSurah(meta);
    setSelectedWord(null);
    setHighlightedAyah(targetAyah);
    updateReaderUrl(meta.number, targetAyah);
    setLoadingSurah(true);
    setSurahError('');
    try {
      const res = await fetch(`/v1/quran/surahs/${meta.number}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t('Could not load surah.', 'تعذر تحميل السورة.'));
      setVerses(data.verses ?? []);
    } catch (e) {
      setSurahError(e instanceof Error ? e.message : t('Could not load surah.', 'تعذر تحميل السورة.'));
      setVerses([]);
    } finally {
      setLoadingSurah(false);
    }
  }

  async function jumpToBookmark(b: ReaderBookmark) {
    setBookmarksOpen(false);
    const meta = surahByNumber.get(b.surahNumber);
    if (!meta) return;
    if (meta.number === selectedSurah.number && verses.length > 0) {
      setHighlightedAyah(b.ayahNumber);
      updateReaderUrl(meta.number, b.ayahNumber);
      const el = document.getElementById(`ayah-${b.ayahNumber}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    await selectSurah(meta, b.ayahNumber);
  }

  async function copyAyahLink(surahNum: number, ayahNum: number) {
    const url = `${window.location.origin}/${locale}/quran?surah=${surahNum}&ayah=${ayahNum}`;
    updateReaderUrl(surahNum, ayahNum);
    setHighlightedAyah(ayahNum);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedAyah(ayahNum);
      window.setTimeout(() => {
        setCopiedAyah((cur) => (cur === ayahNum ? null : cur));
      }, 1800);
    } catch {
      // Clipboard API may be blocked in restricted contexts; URL bar is already updated
    }
  }

  async function toggleBookmark(surahNum: number, ayahNum: number) {
    if (!isAuthenticated) {
      setBookmarksOpen(true);
      return;
    }
    const key = bookmarkKey(surahNum, ayahNum);
    setBookmarkBusyKey(key);
    setBookmarkError('');
    const existing = bookmarksMap.get(key);
    try {
      if (existing) {
        const res = await fetch(
          `/api/bookmarks?surahNumber=${surahNum}&ayahNumber=${ayahNum}`,
          { method: 'DELETE', cache: 'no-store' }
        );
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? t('Could not remove bookmark.', 'تعذر حذف العلامة المرجعية.'));
        }
        setBookmarks((prev) => prev.filter((item) => bookmarkKey(item.surahNumber, item.ayahNumber) !== key));
      } else {
        const res = await fetch('/api/bookmarks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ surahNumber: surahNum, ayahNumber: ayahNum }),
          cache: 'no-store'
        });
        const data = (await res.json().catch(() => ({}))) as {
          bookmark?: ReaderBookmark;
          error?: string;
        };
        if (!res.ok || !data.bookmark) {
          throw new Error(data.error ?? t('Could not save bookmark.', 'تعذر حفظ العلامة المرجعية.'));
        }
        const saved = data.bookmark;
        setBookmarks((prev) =>
          [...prev.filter((item) => bookmarkKey(item.surahNumber, item.ayahNumber) !== key), saved].sort(
            (a, b) => a.surahNumber - b.surahNumber || a.ayahNumber - b.ayahNumber
          )
        );
      }
    } catch (e) {
      setBookmarkError(e instanceof Error ? e.message : t('Bookmark update failed.', 'تعذر تحديث العلامة المرجعية.'));
    } finally {
      setBookmarkBusyKey(null);
    }
  }

  async function removeBookmarkById(b: ReaderBookmark) {
    const key = bookmarkKey(b.surahNumber, b.ayahNumber);
    setBookmarkBusyKey(key);
    setBookmarkError('');
    try {
      const res = await fetch(`/api/bookmarks?id=${encodeURIComponent(b.id)}`, {
        method: 'DELETE',
        cache: 'no-store'
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? t('Could not remove bookmark.', 'تعذر حذف العلامة المرجعية.'));
      }
      setBookmarks((prev) => prev.filter((item) => item.id !== b.id));
    } catch (e) {
      setBookmarkError(e instanceof Error ? e.message : t('Could not remove bookmark.', 'تعذر حذف العلامة المرجعية.'));
    } finally {
      setBookmarkBusyKey(null);
    }
  }

  async function openWord(surah: number, ayah: number, word: ReaderWord) {
    setSelectedWord({ surah, ayah, word });
    setAnalyses([]);
    setAnalysesError('');
    if (!word.occurrenceId) return;
    setLoadingAnalyses(true);
    try {
      const res = await fetch(`/v1/words/${encodeURIComponent(word.occurrenceId)}/analyses`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t('Could not load analyses.', 'تعذر تحميل التحليلات.'));
      setAnalyses(data.analyses ?? []);
    } catch (e) {
      setAnalysesError(e instanceof Error ? e.message : t('Could not load analyses.', 'تعذر تحميل التحليلات.'));
    } finally {
      setLoadingAnalyses(false);
    }
  }

  const reviewLabel = (status: string) => {
    if (status === 'reviewed') return t('Reviewed', 'معتمد');
    if (status === 'suggested') return t('Suggested', 'مقترح');
    if (status === 'rejected') return t('Rejected', 'مرفوض');
    return t('Unreviewed', 'غير مراجع');
  };

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={t('Quran text · Evidence-first reader', 'النص القرآني · قارئ موثق بالمصدر')}
        title={t('The Holy Quran', 'المصحف الشريف')}
        description={t(
          'Select a surah and click any word to inspect its coordinates, recorded analyses, and provenance.',
          'اختر السورة واضغط على أي كلمة لعرض إحداثياتها وتحليلاتها الصرفية ومصدرها الموثق.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs tabular-nums">
              {formatNumber(totalIndexed)} {t('indexed verses', 'آية مفهرسة')}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setBookmarksOpen(true)}
              className="gap-1.5"
            >
              <Bookmark className="size-3.5" />
              <span>{t('Bookmarks', 'العلامات المرجعية')}</span>
              {bookmarks.length > 0 && (
                <Badge variant="secondary" className="ms-0.5 px-1.5 py-0 font-mono text-[10px] tabular-nums">
                  {bookmarks.length}
                </Badge>
              )}
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <Card className="flex max-h-[680px] flex-col gap-0 overflow-hidden p-0">
          <div className="border-b border-border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                type="search"
                value={surahQuery}
                onChange={(e) => setSurahQuery(e.target.value)}
                placeholder={t('Filter surahs…', 'ابحث عن سورة…')}
                aria-label={t('Filter surahs', 'تصفية السور')}
                className="h-9 ps-8 text-xs"
              />
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1" dir={ar ? 'rtl' : 'ltr'}>
            <ul className="divide-y divide-border" aria-label={t('Surah list', 'قائمة السور')}>
              {filteredSurahs.map((s) => {
                const active = s.number === selectedSurah.number;
                return (
                  <li key={s.number}>
                    <Button
                      type="button"
                      variant={active ? 'secondary' : 'ghost'}
                      onClick={() => void selectSurah(s)}
                      className={`h-auto w-full justify-between rounded-none px-3.5 py-2.5 text-start text-xs font-normal ${
                        active ? 'bg-accent font-medium text-accent-foreground hover:bg-accent' : ''
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="w-6 shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {String(s.number).padStart(3, '0')}
                        </span>
                        <span className="truncate">{ar ? s.nameAr : s.nameEn}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {s.indexedAyahs > 0 ? s.indexedAyahs : s.ayahCount}
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        </Card>

        <Card className="min-h-[420px] gap-0 p-6 md:p-8">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div>
              <h2 className="text-xl font-semibold text-foreground">
                {ar ? `سورة ${selectedSurah.nameAr}` : `Surah ${selectedSurah.nameEn}`}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {selectedSurah.revelation === 'makkah' ? t('Makkan', 'مكية') : t('Madinan', 'مدنية')} ·{' '}
                <span className="font-mono tabular-nums">{selectedSurah.ayahCount}</span>{' '}
                {t('verses', 'آية')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2.5" aria-label={t('Font size', 'حجم الخط')}>
                <Type className="size-3.5 text-muted-foreground" />
                <Slider
                  value={[fontSize]}
                  min={20}
                  max={44}
                  step={2}
                  onValueChange={handleFontSizeChange}
                  className="w-24 sm:w-28"
                  aria-label={t('Quran text font size', 'حجم خط النص القرآني')}
                />
                <span className="w-9 font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                  {fontSize}px
                </span>
              </div>

              <div className="inline-flex rounded-[var(--radius)] border border-border bg-muted/40 p-0.5">
                <Button
                  type="button"
                  size="sm"
                  variant={viewMode === 'list' ? 'secondary' : 'ghost'}
                  onClick={() => handleViewModeChange('list')}
                  aria-pressed={viewMode === 'list'}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <List className="size-3.5" />
                  <span className="hidden sm:inline">{t('Verses', 'آيات')}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={viewMode === 'continuous' ? 'secondary' : 'ghost'}
                  onClick={() => handleViewModeChange('continuous')}
                  aria-pressed={viewMode === 'continuous'}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <AlignJustify className="size-3.5" />
                  <span className="hidden sm:inline">{t('Continuous', 'متصل')}</span>
                </Button>
              </div>
            </div>
          </div>

          {surahError && <StatusAlert tone="error" className="mb-4">{surahError}</StatusAlert>}
          {bookmarkError && <StatusAlert tone="error" className="mb-4">{bookmarkError}</StatusAlert>}

          {loadingSurah ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Spinner className="size-4" />
              <span>{t('Loading verses…', 'جارٍ تحميل الآيات…')}</span>
            </div>
          ) : verses.length === 0 ? (
            <EmptyState
              icon={<BookOpenText className="size-5 text-muted-foreground" />}
              title={
                totalIndexed === 0
                  ? t('No Quran archive imported yet', 'لم يُستورد أرشيف المصحف بعد')
                  : t('This surah is not in the current import batch', 'هذه السورة غير مضمنة في دفعة الاستيراد الحالية')
              }
              description={t(
                'Once verified Uthmani verses and words JSON archives are imported, full reading and word inspection appear here.',
                'بعد استيراد ملفي الآيات والكلمات العثمانيين الموثقين، سيظهر التصفح الكامل وتحليل الكلمات هنا.'
              )}
              actions={
                <>
                  {canImport && (
                    <Button asChild>
                      <Link href="/admin/imports" prefetch={false}>
                        <Upload className="size-4" />
                        {t('Open import console', 'فتح صفحة الاستيراد')}
                        <Arrow className="size-4" />
                      </Link>
                    </Button>
                  )}
                  <Button variant={canImport ? 'outline' : 'default'} asChild>
                    <Link href="/search">{t('Search index', 'البحث القرآني')}</Link>
                  </Button>
                </>
              }
            />
          ) : viewMode === 'continuous' ? (
            <div
              className="quran-text text-justify leading-[2.35] text-foreground"
              dir="rtl"
              style={{ fontSize: `${fontSize}px` }}
            >
              {verses.map((v) => {
                const isTarget = highlightedAyah === v.ayah;
                const isBookmarked = bookmarksMap.has(bookmarkKey(v.surah, v.ayah));
                return (
                  <span
                    key={v.sourceRecordKey}
                    id={`ayah-${v.ayah}`}
                    className={`rounded-[var(--radius)] transition-colors ${
                      isTarget ? 'bg-accent/80 ring-1 ring-primary/35' : ''
                    }`}
                  >
                    {v.words.length > 0
                      ? v.words.map((w) => {
                          const isSelected =
                            selectedWord?.surah === v.surah &&
                            selectedWord?.ayah === v.ayah &&
                            selectedWord?.word.position === w.position;
                          return (
                            <Button
                              key={w.sourceRecordKey}
                              type="button"
                              variant={isSelected ? 'secondary' : 'ghost'}
                              onClick={() => void openWord(v.surah, v.ayah, w)}
                              style={{ fontSize: `${fontSize}px` }}
                              className={`quran-text me-1 inline h-auto px-1 py-0 font-normal leading-[1.95] ${
                                isSelected ? 'bg-accent text-primary ring-1 ring-primary/40 hover:bg-accent' : ''
                              }`}
                            >
                              {w.text}
                            </Button>
                          );
                        })
                      : `${v.text} `}
                    <button
                      type="button"
                      onClick={() => void copyAyahLink(v.surah, v.ayah)}
                      title={t('Copy link to ayah', 'نسخ رابط الآية')}
                      className={`mx-1.5 inline-flex items-center align-middle font-sans text-xs tabular-nums ${
                        isBookmarked ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-primary'
                      }`}
                    >
                      ﴿{v.ayah}﴾
                    </button>
                  </span>
                );
              })}
            </div>
          ) : (
            <ol className="divide-y divide-border">
              {verses.map((v) => {
                const key = bookmarkKey(v.surah, v.ayah);
                const isBookmarked = bookmarksMap.has(key);
                const isTarget = highlightedAyah === v.ayah;
                const isBusy = bookmarkBusyKey === key;
                const isCopied = copiedAyah === v.ayah;

                return (
                  <li
                    key={v.sourceRecordKey}
                    id={`ayah-${v.ayah}`}
                    className={`py-6 first:pt-2 last:pb-2 transition-colors ${
                      isTarget ? '-mx-3 rounded-[var(--radius)] bg-accent/50 px-3 ring-1 ring-primary/30' : ''
                    }`}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="font-mono tabular-nums" dir="ltr">
                        {String(v.surah).padStart(2, '0')}:{String(v.ayah).padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-1">
                        {v.words.length > 0 && (
                          <span className="me-2 hidden sm:inline">
                            {t('Click a word to inspect', 'اضغط على أي كلمة للتحليل')}
                          </span>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-foreground"
                          onClick={() => void copyAyahLink(v.surah, v.ayah)}
                          aria-label={t('Copy link to ayah', 'نسخ رابط الآية')}
                          title={isCopied ? t('Link copied', 'تم النسخ') : t('Copy link to ayah', 'نسخ رابط الآية')}
                        >
                          {isCopied ? <Check className="size-3.5 text-primary" /> : <Link2 className="size-3.5" />}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={isBusy}
                          className={`size-7 ${isBookmarked ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                          onClick={() => void toggleBookmark(v.surah, v.ayah)}
                          aria-pressed={isBookmarked}
                          aria-label={
                            isBookmarked
                              ? t('Remove bookmark', 'إزالة العلامة المرجعية')
                              : t('Bookmark ayah', 'حفظ علامة مرجعية')
                          }
                          title={
                            isBookmarked
                              ? t('Remove bookmark', 'إزالة العلامة المرجعية')
                              : t('Bookmark ayah', 'حفظ علامة مرجعية')
                          }
                        >
                          {isBusy ? (
                            <Spinner className="size-3.5" />
                          ) : isBookmarked ? (
                            <BookmarkCheck className="size-3.5" />
                          ) : (
                            <Bookmark className="size-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {v.words.length > 0 ? (
                      <div
                        className="quran-text flex flex-wrap items-baseline gap-x-2 gap-y-2 leading-[2.3] text-foreground"
                        dir="rtl"
                        style={{ fontSize: `${fontSize}px` }}
                      >
                        {v.words.map((w) => {
                          const isSelected =
                            selectedWord?.surah === v.surah &&
                            selectedWord?.ayah === v.ayah &&
                            selectedWord?.word.position === w.position;
                          return (
                            <Button
                              key={w.sourceRecordKey}
                              type="button"
                              variant={isSelected ? 'secondary' : 'ghost'}
                              onClick={() => void openWord(v.surah, v.ayah, w)}
                              style={{ fontSize: `${fontSize}px` }}
                              className={`quran-text h-auto px-1.5 py-0.5 font-normal leading-[1.9] ${
                                isSelected ? 'bg-accent text-primary ring-1 ring-primary/40 hover:bg-accent' : ''
                              }`}
                            >
                              {w.text}
                            </Button>
                          );
                        })}
                      </div>
                    ) : (
                      <p
                        className="quran-text leading-[2.3] text-foreground"
                        dir="rtl"
                        style={{ fontSize: `${fontSize}px` }}
                      >
                        {v.text}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>

      {/* Word analysis drawer */}
      <Sheet open={Boolean(selectedWord)} onOpenChange={(open) => { if (!open) setSelectedWord(null); }}>
        <SheetContent
          side={ar ? 'left' : 'right'}
          className="flex w-full max-w-md flex-col gap-0 bg-card p-0 sm:max-w-md"
        >
          {selectedWord && (
            <>
              <SheetHeader className="border-b border-border px-5 py-4">
                <SheetDescription className="text-[11px] font-medium">
                  {t('Word provenance & analysis', 'موضع الكلمة وتحليلها')}
                </SheetDescription>
                <SheetTitle className="font-mono text-xs tabular-nums" dir="ltr">
                  {selectedWord.surah}:{selectedWord.ayah}:{selectedWord.word.position}
                </SheetTitle>
              </SheetHeader>

              <ScrollArea className="flex-1" dir={ar ? 'rtl' : 'ltr'}>
                <div className="space-y-5 p-5">
                  <Card className="bg-muted/40 py-6 text-center shadow-none">
                    <p className="quran-text text-4xl leading-relaxed text-foreground" dir="rtl">
                      {selectedWord.word.text}
                    </p>
                  </Card>

                  <div className="grid gap-2">
                    <Button asChild className="w-full gap-2">
                      <Link
                        href={`/search?q=${encodeURIComponent(selectedWord.word.text)}&scope=words&mode=word&normalize=true`}
                      >
                        <Search className="size-4" />
                        {t('Search all occurrences in Quran', 'البحث عن جميع مواضع الكلمة')}
                      </Link>
                    </Button>
                    <Button variant="outline" asChild className="w-full gap-2">
                      <Link
                        href={`/search?q=${encodeURIComponent(selectedWord.word.text)}&scope=verses&mode=word&normalize=true`}
                      >
                        <BookOpenText className="size-4" />
                        {t('Find verses containing this word', 'عرض الآيات المحتوية على الكلمة')}
                      </Link>
                    </Button>
                  </div>

                  {selectedWord.word.occurrenceId && (
                    <>
                      <Separator />
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">{t('Occurrence record', 'سجل الموضع')}</span>
                        <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                          <Link href={`/words/${selectedWord.word.occurrenceId}`}>
                            {t('Full word page', 'صفحة الكلمة')}
                            <ExternalLink className="size-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </>
                  )}

                  <Separator />

                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-foreground">
                      {t('Documented morphology analyses', 'التحليلات الصرفية الموثقة')}
                    </h3>

                    {loadingAnalyses ? (
                      <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
                        <Spinner className="size-3.5" />
                        <span>{t('Loading analyses…', 'جارٍ تحميل التحليلات…')}</span>
                      </div>
                    ) : analysesError ? (
                      <StatusAlert tone="error">{analysesError}</StatusAlert>
                    ) : analyses.length === 0 ? (
                      <Card className="bg-muted/30 p-4 text-xs leading-6 text-muted-foreground shadow-none">
                        {t(
                          'No morphology analyses are attached to this word yet. This system never infers roots or lemmas automatically.',
                          'لا توجد تحليلات صرفية مرتبطة بهذه الكلمة حالياً. لا يستنتج النظام الجذور أو الأصول الصرفية تلقائياً.'
                        )}
                      </Card>
                    ) : (
                      <Card className="divide-y divide-border p-0 shadow-none">
                        {analyses.map((a) => (
                          <div key={a.analysis_id} className="space-y-2 p-4 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant={a.review_status === 'reviewed' ? 'default' : 'outline'}>
                                {reviewLabel(a.review_status)}
                              </Badge>
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {a.part_of_speech ?? '—'}
                              </span>
                            </div>
                            <dl className="grid grid-cols-2 gap-2">
                              <div>
                                <dt className="text-muted-foreground">{t('Lemma', 'الأصل')}</dt>
                                <dd className="quran-text text-base text-foreground">{a.lemma_text ?? '—'}</dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">{t('Root', 'الجذر')}</dt>
                                <dd className="quran-text text-base text-foreground">
                                  {a.root_id && a.root_text ? (
                                    <Link href={`/roots/${a.root_id}`} className="text-primary hover:underline">
                                      {a.root_text}
                                    </Link>
                                  ) : (
                                    a.root_text ?? '—'
                                  )}
                                </dd>
                              </div>
                            </dl>
                            {(a.source_title || a.dataset_key) && (
                              <p className="text-[11px] text-muted-foreground">
                                {t('Source', 'المصدر')}: {a.source_title ?? a.dataset_key}
                                {a.dataset_version ? ` · v${a.dataset_version}` : ''}
                                {a.license_status ? ` · ${a.license_status}` : ''}
                              </p>
                            )}
                            {a.review_rationale && (
                              <p className="text-[11px] leading-5 text-muted-foreground">{a.review_rationale}</p>
                            )}
                          </div>
                        ))}
                      </Card>
                    )}
                  </div>
                </div>
              </ScrollArea>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Reading bookmarks drawer */}
      <Sheet open={bookmarksOpen} onOpenChange={setBookmarksOpen}>
        <SheetContent
          side={ar ? 'left' : 'right'}
          className="flex w-full max-w-md flex-col gap-0 bg-card p-0 sm:max-w-md"
        >
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle className="flex items-center gap-2 text-base">
              <Bookmark className="size-4 text-primary" />
              {t('Reading bookmarks', 'العلامات المرجعية')}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {t(
                'Personal ayah bookmarks stored in your account database.',
                'علامات الآيات الشخصية المحفوظة في قاعدة بيانات حسابك.'
              )}
            </SheetDescription>
          </SheetHeader>

          <ScrollArea className="flex-1" dir={ar ? 'rtl' : 'ltr'}>
            <div className="p-5">
              {bookmarkError && <StatusAlert tone="error" className="mb-4">{bookmarkError}</StatusAlert>}

              {!isAuthenticated ? (
                <EmptyState
                  icon={<LogIn className="size-5 text-muted-foreground" />}
                  title={t('Sign in to save bookmarks', 'سجّل الدخول لحفظ العلامات المرجعية')}
                  description={t(
                    'Reading bookmarks are linked to your user account so they persist across sessions and devices.',
                    'ترتبط العلامات المرجعية بحسابك الشخصي لتبقى محفوظة عبر الجلسات والأجهزة.'
                  )}
                  actions={
                    <Button asChild>
                      <Link href="/review/morphology/login" prefetch={false}>
                        <LogIn className="size-4" />
                        {t('Sign in', 'تسجيل الدخول')}
                      </Link>
                    </Button>
                  }
                />
              ) : bookmarks.length === 0 ? (
                <EmptyState
                  icon={<Bookmark className="size-5 text-muted-foreground" />}
                  title={t('No bookmarks yet', 'لا توجد علامات مرجعية بعد')}
                  description={t(
                    'Click the bookmark icon beside any verse while reading to save it here.',
                    'اضغط على أيقونة العلامة المرجعية بجانب أي آية أثناء القراءة لحفظها هنا.'
                  )}
                />
              ) : (
                <Card className="divide-y divide-border p-0 shadow-none">
                  {bookmarks.map((b) => {
                    const meta = surahByNumber.get(b.surahNumber);
                    const key = bookmarkKey(b.surahNumber, b.ayahNumber);
                    const isBusy = bookmarkBusyKey === key;
                    return (
                      <div key={b.id} className="flex items-center justify-between gap-2 p-3.5">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void jumpToBookmark(b)}
                          className="h-auto flex-1 justify-start px-2 py-1.5 text-start font-normal"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-medium text-foreground">
                              {meta ? (ar ? `سورة ${meta.nameAr}` : `Surah ${meta.nameEn}`) : `${b.surahNumber}`}
                            </div>
                            <div className="font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
                              {b.surahNumber}:{b.ayahNumber}
                            </div>
                            {b.note && (
                              <p className="truncate text-xs text-muted-foreground">{b.note}</p>
                            )}
                          </div>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={isBusy}
                          onClick={() => void removeBookmarkById(b)}
                          aria-label={t('Delete bookmark', 'حذف العلامة')}
                          className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                        >
                          {isBusy ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" />}
                        </Button>
                      </div>
                    );
                  })}
                </Card>
              )}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
    </div>
  );
}
