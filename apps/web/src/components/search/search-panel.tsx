'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { BookOpenText, BookText, ChevronLeft, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState, HighlightedText, LabeledField, StatusAlert } from '@/components/shared';
import { formatNumber } from '@/lib/format';

type SearchResult = {
  source_record_key: string;
  surah_number: number;
  ayah_number: number;
  word_position?: number;
  text_original: string;
  word_occurrence_id?: string | null;
  relevance?: number;
};

type SearchResponse = {
  query: string;
  mode: string;
  normalized: boolean;
  results: SearchResult[];
  pagination: { limit: number; offset: number; total?: number };
};

const apiBase = process.env.NEXT_PUBLIC_QKE_API_URL ?? '';
const PAGE_SIZE = 25;

export function SearchPanel() {
  const t = useTranslations('search');
  const locale = useLocale();
  const ar = locale === 'ar';
  const searchParams = useSearchParams();

  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [mode, setMode] = useState(searchParams.get('mode') ?? 'contains');
  const [scope, setScope] = useState<'verses' | 'words'>(
    searchParams.get('scope') === 'words' ? 'words' : 'verses'
  );
  const [normalize, setNormalize] = useState(searchParams.get('normalize') !== 'false');
  const [surah, setSurah] = useState(searchParams.get('surah') ?? '');
  const [fromAyah, setFromAyah] = useState(searchParams.get('fromAyah') ?? '');
  const [toAyah, setToAyah] = useState(searchParams.get('toAyah') ?? '');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [total, setTotal] = useState<number>(0);
  const [offset, setOffset] = useState<number>(0);
  const [activeSearch, setActiveSearch] = useState<{
    query: string;
    mode: string;
    scope: 'verses' | 'words';
    normalize: boolean;
    surah: string;
    fromAyah: string;
    toAyah: string;
  } | null>(null);

  const runSearch = useCallback(
    async (
      criteria: {
        query: string;
        mode: string;
        scope: 'verses' | 'words';
        normalize: boolean;
        surah: string;
        fromAyah: string;
        toAyah: string;
      },
      nextOffset: number
    ) => {
      const trimmed = criteria.query.trim();
      if (!trimmed) return;
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        q: trimmed,
        mode: criteria.mode,
        normalize: String(criteria.normalize),
        limit: String(PAGE_SIZE),
        offset: String(nextOffset)
      });
      if (criteria.surah) params.set('surah', criteria.surah);
      if (criteria.fromAyah) params.set('fromAyah', criteria.fromAyah);
      if (criteria.toAyah) params.set('toAyah', criteria.toAyah);

      try {
        const response = await fetch(
          `${apiBase}/v1/search${criteria.scope === 'words' ? '/words' : ''}?${params}`,
          { cache: 'no-store' }
        );
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          setError(payload.error ?? t('error'));
          setResults(null);
          setTotal(0);
          return;
        }
        const data = (await response.json()) as SearchResponse;
        const rows = data.results ?? [];
        setResults(rows);
        setTotal(typeof data.pagination?.total === 'number' ? data.pagination.total : rows.length);
        setOffset(nextOffset);
        setActiveSearch({ ...criteria, query: trimmed });
      } catch {
        setError(
          ar
            ? 'تعذر الاتصال بخدمة البحث حالياً. تأكد من تشغيل الخادم ثم أعد المحاولة.'
            : 'The search service is currently unreachable. Confirm the API is running and try again.'
        );
        setResults(null);
        setTotal(0);
      } finally {
        setLoading(false);
      }
    },
    [ar, t]
  );

  // Auto-run search when landing with ?q=... (e.g. from Quran reader word drawer)
  const initialQ = (searchParams.get('q') ?? '').trim();
  const initialScope: 'verses' | 'words' = searchParams.get('scope') === 'words' ? 'words' : 'verses';
  const initialMode = searchParams.get('mode') ?? 'contains';
  const initialNormalize = searchParams.get('normalize') !== 'false';
  const initialSurah = searchParams.get('surah') ?? '';
  const initialFrom = searchParams.get('fromAyah') ?? '';
  const initialTo = searchParams.get('toAyah') ?? '';

  useEffect(() => {
    if (!initialQ) return;
    setQuery(initialQ);
    setScope(initialScope);
    setMode(initialMode);
    setNormalize(initialNormalize);
    setSurah(initialSurah);
    setFromAyah(initialFrom);
    setToAyah(initialTo);
    void runSearch(
      {
        query: initialQ,
        mode: initialMode,
        scope: initialScope,
        normalize: initialNormalize,
        surah: initialSurah,
        fromAyah: initialFrom,
        toAyah: initialTo
      },
      0
    );
  }, [initialQ, initialScope, initialMode, initialNormalize, initialSurah, initialFrom, initialTo, runSearch]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!query.trim()) return;
    const urlParams = new URLSearchParams({ q: query.trim(), scope, mode, normalize: String(normalize) });
    if (surah) urlParams.set('surah', surah);
    if (fromAyah) urlParams.set('fromAyah', fromAyah);
    if (toAyah) urlParams.set('toAyah', toAyah);
    window.history.replaceState(null, '', `/${locale}/search?${urlParams.toString()}`);
    await runSearch({ query, mode, scope, normalize, surah, fromAyah, toAyah }, 0);
  }

  const PrevIcon = ar ? ChevronRight : ChevronLeft;
  const NextIcon = ar ? ChevronLeft : ChevronRight;
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;

  return (
    <div className="grid gap-6 lg:grid-cols-[296px_1fr]">
      <Card className="h-fit p-5">
        <CardContent className="p-0">
          <form onSubmit={submit} className="space-y-4">
            <LabeledField htmlFor="q" label={t('query')}>
              <Input
                id="q"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('placeholder')}
                required
                autoComplete="off"
              />
            </LabeledField>

            <LabeledField htmlFor="scope" label={ar ? 'نطاق البحث' : 'Search scope'}>
              <Select
                dir={ar ? 'rtl' : 'ltr'}
                value={scope}
                onValueChange={(value) => {
                  setScope(value as 'verses' | 'words');
                  setMode('contains');
                }}
              >
                <SelectTrigger id="scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="verses">{t('verses')}</SelectItem>
                  <SelectItem value="words">{t('words')}</SelectItem>
                </SelectContent>
              </Select>
            </LabeledField>

            <LabeledField htmlFor="mode" label={t('mode')}>
              <Select dir={ar ? 'rtl' : 'ltr'} value={mode} onValueChange={setMode}>
                <SelectTrigger id="mode" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="contains">{t('contains')}</SelectItem>
                  <SelectItem value="exact">{t('exact')}</SelectItem>
                  <SelectItem value="phrase">{t('phrase')}</SelectItem>
                  <SelectItem value="word">{t('word')}</SelectItem>
                </SelectContent>
              </Select>
            </LabeledField>

            <div className="flex items-center gap-2.5">
              <Checkbox
                id="normalize"
                checked={normalize}
                onCheckedChange={(checked) => setNormalize(checked === true)}
              />
              <Label htmlFor="normalize" className="cursor-pointer text-xs font-normal text-foreground">
                {t('normalize')}
              </Label>
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <SlidersHorizontal className="size-3.5" />
                {ar ? 'تصفية حسب الموضع' : 'Filter by location'}
              </div>
              <LabeledField htmlFor="surah" label={t('surah')}>
                <Input
                  id="surah"
                  type="number"
                  min="1"
                  max="114"
                  className="tabular-nums"
                  value={surah}
                  onChange={(e) => setSurah(e.target.value)}
                />
              </LabeledField>
              <div className="grid grid-cols-2 gap-2.5">
                <LabeledField htmlFor="from" label={t('from')}>
                  <Input
                    id="from"
                    type="number"
                    min="1"
                    className="tabular-nums"
                    value={fromAyah}
                    onChange={(e) => setFromAyah(e.target.value)}
                  />
                </LabeledField>
                <LabeledField htmlFor="to" label={t('to')}>
                  <Input
                    id="to"
                    type="number"
                    min="1"
                    className="tabular-nums"
                    value={toAyah}
                    onChange={(e) => setToAyah(e.target.value)}
                  />
                </LabeledField>
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={loading || !query.trim()}>
              {loading ? (
                <>
                  <Spinner className="size-4" />
                  {t('loading')}
                </>
              ) : (
                <>
                  <Search className="size-4" />
                  {t('submit')}
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      <section aria-live="polite" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
          <h2 className="text-sm font-semibold text-foreground">{t('results')}</h2>
          {results && (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-mono text-xs tabular-nums">
                {ar
                  ? `${formatNumber(total)} نتيجة إجمالاً`
                  : `${formatNumber(total)} total ${total === 1 ? 'result' : 'results'}`}
              </Badge>
              {total > PAGE_SIZE && (
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                  {offset + 1}–{Math.min(offset + results.length, total)} / {total}
                </span>
              )}
            </div>
          )}
        </div>
        <Separator />

        {loading && (
          <Card className="flex min-h-48 items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
            <Spinner className="size-4" />
            <span>{t('loading')}</span>
          </Card>
        )}

        {error && <StatusAlert tone="error">{error}</StatusAlert>}

        {!loading && results?.length === 0 && (
          <Card className="p-0">
            <EmptyState
              icon={<Search className="size-5 text-muted-foreground" />}
              title={t('noResults')}
              description={
                ar
                  ? 'إذا لم تُستورد الآيات بعد إلى قاعدة البيانات، ستظهر النتائج هنا فور استيرادها.'
                  : 'Results will appear once verse projections are imported into the database.'
              }
            />
          </Card>
        )}

        {!loading && results && results.length > 0 && activeSearch && (
          <>
            <Card className="divide-y divide-border overflow-hidden p-0">
              {results.map((item, index) => (
                <article
                  key={`${item.source_record_key}-${index}`}
                  className="p-5 transition-colors duration-150 hover:bg-muted/60"
                >
                  <div className="mb-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {t('position', { surah: item.surah_number, ayah: item.ayah_number })}
                      {item.word_position ? (
                        <span className="ms-2 font-mono text-[11px]" dir="ltr">
                          · #{item.word_position}
                        </span>
                      ) : null}
                    </span>
                    <span className="font-mono tabular-nums">#{offset + index + 1}</span>
                  </div>
                  <p className="quran-text text-xl leading-[2.2] text-foreground md:text-2xl" dir="rtl">
                    <HighlightedText
                      text={item.text_original}
                      query={activeSearch.query}
                      normalize={activeSearch.normalize}
                      mode={activeSearch.mode}
                    />
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                      <Link href={`/quran?surah=${item.surah_number}&ayah=${item.ayah_number}`}>
                        <BookOpenText className="size-3.5" />
                        {ar ? 'افتح في القارئ' : 'Open in reader'}
                      </Link>
                    </Button>
                    {item.word_occurrence_id && (
                      <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                        <Link href={`/words/${item.word_occurrence_id}`}>
                          <BookText className="size-3.5" />
                          {ar ? 'استكشاف التحليل الصرفي' : 'Explore morphology'}
                        </Link>
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </Card>

            {(hasPrev || hasNext) && (
              <div className="flex items-center justify-between pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!hasPrev || loading}
                  onClick={() => void runSearch(activeSearch, Math.max(0, offset - PAGE_SIZE))}
                >
                  <PrevIcon className="size-4" />
                  {ar ? 'السابق' : 'Previous'}
                </Button>
                <span className="font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
                  {Math.floor(offset / PAGE_SIZE) + 1} / {Math.ceil(total / PAGE_SIZE)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!hasNext || loading}
                  onClick={() => void runSearch(activeSearch, offset + PAGE_SIZE)}
                >
                  {ar ? 'التالي' : 'Next'}
                  <NextIcon className="size-4" />
                </Button>
              </div>
            )}
          </>
        )}

        {results === null && !loading && !error && (
          <Card className="p-0">
            <EmptyState
              icon={<Search className="size-5 text-muted-foreground" />}
              title={ar ? 'ابدأ بالبحث في النص القرآني' : 'Start searching the Quranic text'}
              description={
                ar
                  ? 'أدخل كلمة أو عبارة للبحث في نصوص الآيات أو كلمات المصحف بصورة مستقلة مع خيارات التطبيع والتصفية.'
                  : 'Enter a word or phrase to search verse text or individual Quranic words independently with normalization and range filters.'
              }
            />
          </Card>
        )}
      </section>
    </div>
  );
}
