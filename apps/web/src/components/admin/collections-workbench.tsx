'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  Shapes,
  Sparkles,
  Trash2,
  XCircle
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  EmptyState,
  LabeledField,
  PageHeader,
  StatStrip,
  StatusAlert
} from '@/components/shared';
import { formatNumber } from '@/lib/format';
import {
  collectionKindLabel,
  collectionStatusLabel,
  matchingStrategyLabel
} from '@/lib/qke-patterns';

export type ManagedCollection = {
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
  parent_collection_id: string | null;
  parent_title_ar: string | null;
  generation_method: string;
  review_status: string;
  verse_count: number;
};

function statusVariant(status: string): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'published' || status === 'approved') return 'default';
  if (status === 'rejected') return 'destructive';
  if (status === 'draft' || status === 'under_review') return 'secondary';
  return 'outline';
}

export function CollectionsWorkbench({
  locale,
  initialCollections,
  hasImportedBatch,
  indexedVerses
}: {
  locale: string;
  initialCollections: ManagedCollection[];
  hasImportedBatch: boolean;
  indexedVerses: number;
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);

  const [collections, setCollections] = useState<ManagedCollection[]>(initialCollections);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Auto-generate form state
  const [tokenLength, setTokenLength] = useState('5');
  const [minOccurrences, setMinOccurrences] = useState('3');
  const [genKind, setGenKind] = useState('all');

  // Create custom pattern form state
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [pattern, setPattern] = useState('');
  const [strategy, setStrategy] = useState<'prefix' | 'suffix' | 'manual'>('manual');
  const [description, setDescription] = useState('');

  const summary = useMemo(() => {
    let drafts = 0;
    let published = 0;
    let verseLinks = 0;
    for (const c of collections) {
      if (c.review_status === 'draft' || c.review_status === 'under_review') drafts += 1;
      if (c.review_status === 'published' || c.review_status === 'approved') published += 1;
      verseLinks += c.verse_count;
    }
    return { total: collections.length, drafts, published, verseLinks };
  }, [collections]);

  const filtered = useMemo(() => {
    const byParent = new Map<string | null, ManagedCollection[]>();
    for (const collection of collections) {
      const parentId = collection.parent_collection_id ?? null;
      const siblings = byParent.get(parentId) ?? [];
      siblings.push(collection);
      byParent.set(parentId, siblings);
    }
    for (const siblings of byParent.values()) {
      siblings.sort((a, b) =>
        (a.token_count ?? 0) - (b.token_count ?? 0) ||
        a.title_ar.localeCompare(b.title_ar, 'ar')
      );
    }
    const ordered: ManagedCollection[] = [];
    const visited = new Set<string>();
    const visit = (parentId: string | null) => {
      for (const item of byParent.get(parentId) ?? []) {
        if (visited.has(item.id)) continue;
        visited.add(item.id);
        ordered.push(item);
        visit(item.id);
      }
    };
    visit(null);
    // Keep orphaned records visible if their parent is missing or cyclic.
    for (const item of collections) {
      if (!visited.has(item.id)) ordered.push(item);
    }
    return statusFilter === 'all'
      ? ordered
      : ordered.filter((c) => c.review_status === statusFilter);
  }, [collections, statusFilter]);

  const hierarchyDepth = useMemo(() => {
    const byId = new Map(collections.map((item) => [item.id, item]));
    const depths = new Map<string, number>();
    const depthOf = (id: string, trail = new Set<string>()): number => {
      if (depths.has(id)) return depths.get(id)!;
      if (trail.has(id)) return 0;
      const item = byId.get(id);
      if (!item?.parent_collection_id || !byId.has(item.parent_collection_id)) {
        depths.set(id, 0);
        return 0;
      }
      const nextTrail = new Set(trail);
      nextTrail.add(id);
      const depth = depthOf(item.parent_collection_id, nextTrail) + 1;
      depths.set(id, depth);
      return depth;
    };
    for (const item of collections) depthOf(item.id);
    return depths;
  }, [collections]);

  async function refreshList() {
    const res = await fetch('/api/admin/collections', { cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as {
      collections?: ManagedCollection[];
      error?: string;
    };
    if (!res.ok) throw new Error(data.error ?? t('Could not refresh collections.', 'تعذر تحديث قائمة المجموعات.'));
    setCollections(data.collections ?? []);
  }

  async function handleGenerate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          tokenLength: Number(tokenLength),
          minOccurrences: Number(minOccurrences),
          kind: genKind
        }),
        cache: 'no-store'
      });
      const data = (await res.json().catch(() => ({}))) as {
        collections?: number;
        collectionItems?: number;
        retiredStaleDrafts?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? t('Generation failed.', 'تعذر توليد المجموعات.'));
      await refreshList();
      setSuccessMsg(
        ar
          ? `اكتمل بناء الشجرة: ${formatNumber(data.collections ?? 0)} مجموعة، ${formatNumber(data.collectionItems ?? 0)} ارتباط آية، ${formatNumber(data.retiredStaleDrafts ?? 0)} مسودة قديمة مؤرشفة.`
          : `Hierarchy generated: ${formatNumber(data.collections ?? 0)} groups, ${formatNumber(data.collectionItems ?? 0)} verse links, ${formatNumber(data.retiredStaleDrafts ?? 0)} stale drafts retired.`
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t('Generation failed.', 'تعذر توليد المجموعات.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!titleAr.trim() || !pattern.trim()) return;
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          titleAr: titleAr.trim(),
          titleEn: titleEn.trim(),
          pattern: pattern.trim(),
          strategy,
          description: description.trim()
        }),
        cache: 'no-store'
      });
      const data = (await res.json().catch(() => ({}))) as { verseCount?: number; error?: string };
      if (!res.ok) throw new Error(data.error ?? t('Could not create collection.', 'تعذر إنشاء المجموعة.'));
      await refreshList();
      setTitleAr('');
      setTitleEn('');
      setPattern('');
      setDescription('');
      setSuccessMsg(
        ar
          ? `تم إنشاء المسودة بنجاح وربط ${formatNumber(data.verseCount ?? 0)} آية مطابقة.`
          : `Draft collection created with ${formatNumber(data.verseCount ?? 0)} matched verses.`
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t('Could not create collection.', 'تعذر إنشاء المجموعة.'));
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(id: string, reviewStatus: string) {
    setBusyRowId(id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const rationale = window.prompt(ar ? 'اكتب مبرر القرار (10 أحرف على الأقل):' : 'Enter decision rationale (at least 10 characters):')?.trim() ?? '';
      if (rationale.length < 10) return;
      const res = await fetch(`/api/admin/collections/${encodeURIComponent(id)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewStatus, rationale }),
        cache: 'no-store'
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? t('Could not update status.', 'تعذر تحديث الحالة.'));
      setCollections((prev) =>
        prev.map((c) => (c.id === id ? { ...c, review_status: reviewStatus } : c))
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t('Could not update status.', 'تعذر تحديث الحالة.'));
    } finally {
      setBusyRowId(null);
    }
  }

  async function deleteCollection(id: string) {
    setBusyRowId(id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(`/api/admin/collections/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        cache: 'no-store'
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? t('Could not delete collection.', 'تعذر حذف المجموعة.'));
      setCollections((prev) => prev.filter((c) => c.id !== id));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t('Could not delete collection.', 'تعذر حذف المجموعة.'));
    } finally {
      setBusyRowId(null);
    }
  }

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={t('Governance · Pattern curation', 'الحوكمة · تنظيم الأنماط القرآنية')}
        title={t('Pattern collections workbench', 'إدارة مجموعات الأنماط القرآنية')}
        description={t(
          'Scan imported verses for repeating openings and endings, create custom pattern groups, and approve or publish them.',
          'افحص الآيات المفهرسة لاستخراج الفواتح والخواتيم المتكررة أو أنشئ مجموعات مخصصة ثم اعتمدها للنشر العام.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs tabular-nums">
              {formatNumber(indexedVerses)} {t('indexed verses', 'آية مفهرسة')}
            </Badge>
            <Button variant="outline" size="sm" asChild>
              <Link href="/collections">
                <Shapes className="size-4" />
                {t('View public page', 'الصفحة العامة')}
              </Link>
            </Button>
          </div>
        }
      />

      <StatStrip
        ariaLabel={t('Collections status counts', 'إحصائيات المجموعات')}
        items={[
          { label: t('Total collections', 'إجمالي المجموعات'), value: summary.total },
          { label: t('Drafts awaiting review', 'مسودات قيد المراجعة'), value: summary.drafts },
          { label: t('Approved / published', 'معتمدة ومنشورة'), value: summary.published },
          { label: t('Matched verse links', 'روابط الآيات'), value: summary.verseLinks }
        ]}
      />

      {!hasImportedBatch && (
        <StatusAlert
          tone="info"
          title={t('Quran text seed required', 'يلزم تحميل بيانات المصحف الثابتة')}
        >
          {t(
            'The immutable Uthmani dataset is seeded automatically during deployment. Pattern generation becomes available after the seed completes.',
            'تُحمّل بيانات المصحف العثماني الثابتة تلقائياً عند النشر، وتتاح عملية توليد الأنماط بعد اكتمال التحميل.'
          )}
        </StatusAlert>
      )}

      {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}
      {successMsg && <StatusAlert tone="success">{successMsg}</StatusAlert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" />
              {t('Scan repeating patterns (drafts)', 'استخراج الأنماط المتكررة (مسودات)')}
            </CardTitle>
            <CardDescription className="text-xs">
              {t(
                'Builds a recursive pattern tree from the unified QUL Quran corpus. Every level is saved as a draft until reviewed.',
                'يبني شجرة أنماط متفرعة من بيانات QUL الموحدة، ويحفظ كل المستويات كمسودات حتى مراجعتها واعتمادها.'
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <form onSubmit={handleGenerate} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <LabeledField htmlFor="gen-kind" label={t('Pattern kind', 'نوع النمط')}>
                  <Select dir={ar ? 'rtl' : 'ltr'} value={genKind} onValueChange={setGenKind}>
                    <SelectTrigger id="gen-kind" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('All types', 'الكل')}</SelectItem>
                      <SelectItem value="verse_opening">{t('Verse openings', 'فواتح الآيات')}</SelectItem>
                      <SelectItem value="verse_ending">{t('Verse endings', 'خواتيم الآيات')}</SelectItem>
                      <SelectItem value="surah_ending">{t('Surah endings', 'خواتيم السور')}</SelectItem>
                    </SelectContent>
                  </Select>
                </LabeledField>

                <LabeledField htmlFor="gen-len" label={t('Maximum hierarchy depth', 'أقصى عمق للتفرع')}>
                  <Select dir={ar ? 'rtl' : 'ltr'} value={tokenLength} onValueChange={setTokenLength}>
                    <SelectTrigger id="gen-len" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1</SelectItem>
                      <SelectItem value="2">2</SelectItem>
                      <SelectItem value="3">3</SelectItem>
                      <SelectItem value="4">4</SelectItem>
                      <SelectItem value="5">5</SelectItem>
                    </SelectContent>
                  </Select>
                </LabeledField>

                <LabeledField htmlFor="gen-min" label={t('Min occurrences', 'أقل تكرار')}>
                  <Input
                    id="gen-min"
                    type="number"
                    min={2}
                    max={100}
                    className="tabular-nums"
                    value={minOccurrences}
                    onChange={(e) => setMinOccurrences(e.target.value)}
                  />
                </LabeledField>
              </div>

              <Button type="submit" disabled={busy || !hasImportedBatch}>
                {busy ? <Spinner className="size-4" /> : <Sparkles className="size-4" />}
                {t('Generate candidate drafts', 'توليد مسودات الأنماط')}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="p-6">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="size-4 text-primary" />
              {t('Create custom pattern collection', 'إنشاء مجموعة أنماط مخصصة')}
            </CardTitle>
            <CardDescription className="text-xs">
              {t(
                'Matches verses strictly against the imported database and creates a draft collection.',
                'يطابق الآيات فعلياً من قاعدة البيانات المستوردة ويحفظ المجموعة كمسودة للمراجعة.'
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <LabeledField htmlFor="pc-title-ar" label={t('Arabic title', 'العنوان بالعربية')}>
                  <Input
                    id="pc-title-ar"
                    value={titleAr}
                    onChange={(e) => setTitleAr(e.target.value)}
                    placeholder={ar ? 'مثال: آيات النداء بيا أيها الذين آمنوا' : 'Arabic title'}
                    required
                  />
                </LabeledField>
                <LabeledField htmlFor="pc-title-en" label={t('English title (optional)', 'العنوان بالإنجليزية (اختياري)')}>
                  <Input
                    id="pc-title-en"
                    value={titleEn}
                    onChange={(e) => setTitleEn(e.target.value)}
                    placeholder="Optional English title"
                    dir="ltr"
                  />
                </LabeledField>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
                <LabeledField htmlFor="pc-pattern" label={t('Arabic pattern text', 'نص النمط')}>
                  <Input
                    id="pc-pattern"
                    value={pattern}
                    onChange={(e) => setPattern(e.target.value)}
                    placeholder={ar ? 'يا أيها الذين آمنوا' : 'يا أيها الذين آمنوا'}
                    dir="rtl"
                    required
                  />
                </LabeledField>
                <LabeledField htmlFor="pc-strategy" label={t('Match mode', 'طريقة المطابقة')}>
                  <Select
                    dir={ar ? 'rtl' : 'ltr'}
                    value={strategy}
                    onValueChange={(v) => setStrategy(v as 'prefix' | 'suffix' | 'manual')}
                  >
                    <SelectTrigger id="pc-strategy" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="prefix">{t('Opening (prefix)', 'بداية الآية')}</SelectItem>
                      <SelectItem value="suffix">{t('Ending (suffix)', 'نهاية الآية')}</SelectItem>
                      <SelectItem value="manual">{t('Contains phrase', 'يحتوي العبارة')}</SelectItem>
                    </SelectContent>
                  </Select>
                </LabeledField>
              </div>

              <LabeledField htmlFor="pc-desc" label={t('Description (optional)', 'وصف مختصر (اختياري)')}>
                <Textarea
                  id="pc-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </LabeledField>

              <Button type="submit" disabled={busy || !hasImportedBatch || !titleAr.trim() || !pattern.trim()}>
                {busy ? <Spinner className="size-4" /> : <Plus className="size-4" />}
                {t('Create draft collection', 'إنشاء مسودة المجموعة')}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card className="hidden gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-foreground">{t('Collections queue', 'قائمة المجموعات')}</h2>
            <Tabs value={statusFilter} onValueChange={setStatusFilter} dir={ar ? 'rtl' : 'ltr'}>
              <TabsList className="h-8">
                <TabsTrigger value="all" className="text-xs">{t('All', 'الكل')}</TabsTrigger>
                <TabsTrigger value="draft" className="text-xs">{t('Draft', 'مسودة')}</TabsTrigger>
                <TabsTrigger value="published" className="text-xs">{t('Published', 'منشور')}</TabsTrigger>
                <TabsTrigger value="rejected" className="text-xs">{t('Rejected', 'مرفوض')}</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void refreshList().catch((e) => setErrorMsg(String(e)))}
          >
            <RefreshCw className="size-3.5" />
            {t('Refresh', 'تحديث')}
          </Button>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Shapes className="size-5 text-muted-foreground" />}
            title={t('No collections in this view', 'لا توجد مجموعات في هذا العرض')}
            description={t(
              'Generate candidate patterns or create a custom collection above.',
              'استخدم أداة توليد الأنماط أو أنشئ مجموعة مخصصة بالأعلى.'
            )}
          />
        ) : (
          <Table className="min-w-[820px] text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="px-5">{t('Title & pattern', 'العنوان والنمط')}</TableHead>
                <TableHead className="px-4">{t('Type', 'التصنيف')}</TableHead>
                <TableHead className="px-4">{t('Verses', 'الآيات')}</TableHead>
                <TableHead className="px-4">{t('Status', 'الحالة')}</TableHead>
                <TableHead className="px-5 text-end">{t('Actions', 'إجراءات')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((c) => {
                const isBusy = busyRowId === c.id;
                return (
                  <TableRow key={c.id}>
                    <TableCell className="max-w-[300px] px-5 py-3">
                      <div
                        className="font-medium text-foreground"
                        style={{ paddingInlineStart: `${Math.min(hierarchyDepth.get(c.id) ?? 0, 6) * 18}px` }}
                      >
                        {(hierarchyDepth.get(c.id) ?? 0) > 0 && (
                          <span className="me-1.5 text-muted-foreground" aria-label={t('Subgroup', 'مجموعة فرعية')}>↳</span>
                        )}
                        {ar ? c.title_ar : (c.title_en || c.title_ar)}
                      </div>
                      {(c.parent_title_ar || (hierarchyDepth.get(c.id) ?? 0) > 0) && (
                        <div className="ps-4 text-[10px] text-muted-foreground">
                          {t('Child of', 'فرع من')}: {c.parent_title_ar ?? t('Parent group', 'المجموعة الرئيسية')}
                        </div>
                      )}
                      <div className="quran-text truncate text-sm text-muted-foreground" dir="rtl">
                        {c.pattern_original}
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-muted-foreground">
                      <div>{collectionKindLabel(c.collection_kind, ar)}</div>
                      <div className="text-[11px]">{matchingStrategyLabel(c.matching_strategy, ar)}</div>
                    </TableCell>
                    <TableCell className="px-4 py-3 font-mono tabular-nums text-foreground">
                      {formatNumber(c.verse_count)}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <Badge variant={statusVariant(c.review_status)}>
                        {collectionStatusLabel(c.review_status, ar)}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {c.review_status !== 'published' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void updateStatus(c.id, 'published')}
                            className="h-7 gap-1 px-2 text-xs"
                          >
                            <CheckCircle2 className="size-3.5 text-primary" />
                            {t('Publish', 'نشر')}
                          </Button>
                        )}
                        {c.review_status !== 'rejected' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => void updateStatus(c.id, 'rejected')}
                            className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                          >
                            <XCircle className="size-3.5" />
                            {t('Reject', 'رفض')}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void deleteCollection(c.id)}
                          aria-label={t('Delete collection', 'حذف المجموعة')}
                          className="size-7 text-muted-foreground hover:text-destructive"
                        >
                          {isBusy ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" />}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
