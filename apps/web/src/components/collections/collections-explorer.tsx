'use client';

import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Search,
  Settings2,
  Shapes
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState, PageHeader, StatStrip } from '@/components/shared';
import { formatNumber } from '@/lib/format';
import {
  collectionKindLabel,
  matchingStrategyLabel
} from '@/lib/qke-patterns';

export type PublicCollection = {
  id: string;
  slug: string;
  title_ar: string;
  title_en: string | null;
  description: string | null;
  collection_kind: string;
  matching_strategy: string;
  pattern_original: string;
  pattern_normalized: string | null;
  token_count: number | null;
  verse_count: number;
  children_count: number;
};

export function CollectionsExplorer({
  locale,
  collections,
  canManage
}: {
  locale: string;
  collections: PublicCollection[];
  canManage: boolean;
}) {
  const ar = locale === 'ar';
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const [kind, setKind] = useState<string>('all');
  const [query, setQuery] = useState('');

  const countsByKind = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of collections) {
      map.set(c.collection_kind, (map.get(c.collection_kind) ?? 0) + 1);
    }
    return map;
  }, [collections]);

  const totalVerseLinks = useMemo(
    () => collections.reduce((sum, c) => sum + c.verse_count, 0),
    [collections]
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return collections.filter((c) => {
      if (kind !== 'all' && c.collection_kind !== kind) return false;
      if (!needle) return true;
      return (
        c.title_ar.toLowerCase().includes(needle) ||
        (c.title_en ?? '').toLowerCase().includes(needle) ||
        c.pattern_original.toLowerCase().includes(needle) ||
        (c.pattern_normalized ?? '').toLowerCase().includes(needle) ||
        (c.description ?? '').toLowerCase().includes(needle)
      );
    });
  }, [collections, kind, query]);

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={ar ? 'الأنماط النصية الموثقة' : 'Verified textual patterns'}
        title={ar ? 'مجموعات الأنماط القرآنية' : 'Quranic Pattern Collections'}
        description={
          ar
            ? 'استكشف مجموعات فواتح الآيات وخواتيمها وخواتيم السور والأنماط اللفظية المعتمدة بعد المراجعة العلمية.'
            : 'Explore scholar-reviewed verse openings, verse endings, surah endings, and curated Quranic textual patterns.'
        }
        actions={
          canManage ? (
            <Button asChild size="sm">
              <Link href="/admin/collections" prefetch={false}>
                <Settings2 className="size-4" />
                {ar ? 'إدارة المجموعات والتوليد' : 'Manage & generate'}
              </Link>
            </Button>
          ) : undefined
        }
      />

      <StatStrip
        ariaLabel={ar ? 'ملخص مجموعات الأنماط' : 'Pattern collections summary'}
        items={[
          { label: ar ? 'المجموعات المنشورة' : 'Published collections', value: collections.length },
          { label: ar ? 'إجمالي الآيات المرتبطة' : 'Matched verse links', value: totalVerseLinks },
          { label: ar ? 'فواتح الآيات' : 'Verse openings', value: countsByKind.get('verse_opening') ?? 0 },
          { label: ar ? 'خواتيم الآيات والسور' : 'Verse & surah endings', value: (countsByKind.get('verse_ending') ?? 0) + (countsByKind.get('surah_ending') ?? 0) }
        ]}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={kind} onValueChange={setKind} dir={ar ? 'rtl' : 'ltr'}>
          <TabsList className="flex-wrap">
            <TabsTrigger value="all">{ar ? 'الكل' : 'All'}</TabsTrigger>
            <TabsTrigger value="verse_opening">{ar ? 'فواتح الآيات' : 'Openings'}</TabsTrigger>
            <TabsTrigger value="verse_ending">{ar ? 'خواتيم الآيات' : 'Endings'}</TabsTrigger>
            <TabsTrigger value="surah_ending">{ar ? 'خواتيم السور' : 'Surah endings'}</TabsTrigger>
            <TabsTrigger value="manual">{ar ? 'مخصصة' : 'Custom'}</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={ar ? 'ابحث في عنوان المجموعة أو النمط…' : 'Filter by title or pattern…'}
            aria-label={ar ? 'تصفية المجموعات' : 'Filter collections'}
            className="h-9 ps-8 text-xs"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card className="p-0">
          <EmptyState
            icon={<Shapes className="size-5 text-muted-foreground" />}
            title={
              collections.length === 0
                ? ar
                  ? 'لا توجد مجموعات أنماط منشورة بعد'
                  : 'No published pattern collections yet'
                : ar
                  ? 'لا توجد مجموعات مطابقة للتصفية الحالية'
                  : 'No collections match your filter'
            }
            description={
              collections.length === 0
                ? ar
                  ? 'تظهر هنا فقط المجموعات المعتمدة والمنشورة بعد فحص الآيات المفهرسة ومراجعتها.'
                  : 'Only approved and published pattern collections appear here after scanning indexed verses and reviewing candidates.'
                : ar
                  ? 'جرّب تغيير التصنيف أو مسح عبارة البحث.'
                  : 'Try switching categories or clearing your search query.'
            }
            actions={
              <div className="flex flex-wrap items-center justify-center gap-2">
                {canManage && collections.length === 0 && (
                  <Button asChild size="sm">
                    <Link href="/admin/collections" prefetch={false}>
                      <Settings2 className="size-4" />
                      {ar ? 'إنشاء أو توليد مجموعات' : 'Generate or create'}
                    </Link>
                  </Button>
                )}
                <Button variant={canManage && collections.length === 0 ? 'outline' : 'default'} asChild size="sm">
                  <Link href="/search">
                    <Search className="size-4" />
                    {ar ? 'البحث القرآني' : 'Search Quran'}
                  </Link>
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((row) => (
            <Link key={row.id} href={`/collections/${row.id}`} className="group">
              <Card className="flex h-full flex-col justify-between gap-4 p-5 transition-colors duration-150 group-hover:border-primary/40">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="secondary" className="text-[11px] font-normal">
                      {collectionKindLabel(row.collection_kind, ar)}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                      {formatNumber(row.verse_count)} {ar ? 'آية' : 'verses'}
                    </Badge>
                  </div>
                  <div>
                    <CardTitle className="text-base leading-snug">
                      {ar ? row.title_ar : (row.title_en || row.title_ar)}
                    </CardTitle>
                    {row.description && (
                      <CardDescription className="mt-1.5 line-clamp-2 text-xs leading-5">
                        {row.description}
                      </CardDescription>
                    )}
                  </div>
                  <p className="quran-text rounded-[var(--radius)] bg-muted/40 px-3 py-2 text-center text-xl leading-[2] text-foreground" dir="rtl">
                    {row.pattern_original}
                  </p>
                  {row.children_count > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {formatNumber(row.children_count)} {ar ? 'مجموعات فرعية' : 'subgroups'}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                  <span className="text-muted-foreground">
                    {matchingStrategyLabel(row.matching_strategy, ar)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-primary">
                    {ar ? 'استعراض الآيات' : 'View verses'}
                    <Arrow className="size-3.5" />
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
