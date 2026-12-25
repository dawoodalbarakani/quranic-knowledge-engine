'use client';

import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ClipboardCheck,
  Database,
  History,
  LogIn,
  Scale,
  Search,
  Shapes,
  Upload,
  Users
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState, KpiCard, PageHeader } from '@/components/shared';
import {
  CorpusCoverageChart,
  type CoverageBucket
} from '@/components/dashboard/corpus-coverage-chart';
import type { CurrentUserSummary } from '@/lib/qke-current-user';

export type DashboardActivityItem = {
  id: string;
  kind: 'import' | 'review' | 'license';
  titleAr: string;
  titleEn: string;
  meta: string;
  status: string;
  timestamp: string | null;
};

export type SurahCoverageRow = {
  number: number;
  nameAr: string;
  nameEn: string;
  revelation: 'makkah' | 'madinah';
  indexed: number;
  total: number;
};

export type DashboardStats = {
  verses: number;
  referenceVerses: number;
  words: number;
  collections: number;
  datasets: number;
  approvedDatasets: number;
  pendingReviews: number;
  reviewedAnalyses: number;
  activeUsers: number | null;
  makkanIndexed: number;
  makkanTotal: number;
  madinanIndexed: number;
  madinanTotal: number;
  coverageBuckets: CoverageBucket[];
  topSurahs: SurahCoverageRow[];
  recentActivity: DashboardActivityItem[];
};

function formatDateShort(raw: string | null, ar: boolean): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(ar ? 'ar' : 'en', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function statusBadgeVariant(status: string): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'imported' || status === 'reviewed' || status === 'approved') return 'default';
  if (status === 'rejected' || status === 'failed') return 'destructive';
  if (status === 'restricted' || status === 'pending') return 'secondary';
  return 'outline';
}

function activityIcon(kind: DashboardActivityItem['kind']) {
  if (kind === 'import') return <Upload className="size-3.5 text-primary" />;
  if (kind === 'review') return <ClipboardCheck className="size-3.5 text-primary" />;
  return <Scale className="size-3.5 text-primary" />;
}

export function DashboardOverview({
  locale,
  stats,
  currentUser
}: {
  locale: string;
  stats: DashboardStats | null;
  currentUser: CurrentUserSummary | null;
}) {
  const ar = locale === 'ar';
  const numLocale = ar ? 'ar' : 'en';
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const perms = new Set(currentUser?.permissions ?? []);
  const canImport = perms.has('qke.quran.import');
  const canReview = perms.has('qke.morphology.review.read');
  const canLicenses = perms.has('qke.morphology.license.review');
  const canUsers = perms.has('qke.users.manage');

  const versesPct = stats
    ? Math.min(100, Math.round((stats.verses / Math.max(1, stats.referenceVerses)) * 1000) / 10)
    : 0;
  const makkanPct = stats
    ? Math.min(100, Math.round((stats.makkanIndexed / Math.max(1, stats.makkanTotal)) * 1000) / 10)
    : 0;
  const madinanPct = stats
    ? Math.min(100, Math.round((stats.madinanIndexed / Math.max(1, stats.madinanTotal)) * 1000) / 10)
    : 0;

  const workflows = [
    {
      icon: Search,
      title: ar ? 'البحث القرآني' : 'Quran search',
      description: ar
        ? 'بحث فوري في الآيات والكلمات مع تطبيع اختياري وتمييز مطابقات وروابط مباشرة للقارئ.'
        : 'Search verses and words with optional normalization, safe highlights, and deep reader links.',
      href: '/search',
      action: ar ? 'فتح البحث' : 'Open search',
      disablePrefetch: false
    },
    {
      icon: BookOpenText,
      title: ar ? 'قارئ المصحف الشريف' : 'Quran reader',
      description: ar
        ? 'تصفح السور الـ 114 بالوضع المتصل أو آية بآية مع علامات مرجعية وتحليل الكلمات.'
        : 'Read all 114 surahs in verse or continuous mode with bookmarks and word inspection.',
      href: '/quran',
      action: ar ? 'فتح القارئ' : 'Open reader',
      disablePrefetch: false
    },
    {
      icon: Shapes,
      title: ar ? 'مجموعات الأنماط' : 'Pattern collections',
      description: ar
        ? 'استعرض مجموعات الأنماط النصية التي استوفت المراجعة العلمية والاعتماد.'
        : 'Browse textual pattern collections that passed scholarly review and publication.',
      href: '/collections',
      action: ar ? 'عرض المجموعات' : 'View collections',
      disablePrefetch: false
    },
    canReview && {
      icon: ClipboardCheck,
      title: ar ? 'مراجعة التحليلات الصرفية' : 'Morphology review queue',
      description: ar
        ? 'تحقق من إسناد الكلمات والجذور والإحالات المصدرية قبل اعتماد أي تحليل.'
        : 'Inspect word provenance, lemmas, roots, and citations before recording decisions.',
      href: '/review/morphology',
      action: ar ? 'فتح طابور المراجعة' : 'Open review queue',
      disablePrefetch: true
    },
    canLicenses && {
      icon: Scale,
      title: ar ? 'حوكمة تراخيص المصادر' : 'Source license governance',
      description: ar
        ? 'سجّل مجموعات البيانات المرشحة ووثّق شروط الاستخدام التجاري وإعادة التوزيع.'
        : 'Register candidate datasets and audit commercial-use and redistribution terms.',
      href: '/admin/morphology/licenses',
      action: ar ? 'إدارة التراخيص' : 'Manage licenses',
      disablePrefetch: true
    },
    canImport && {
      icon: Upload,
      title: ar ? 'استيراد أرشيفات المصحف' : 'Quran archive imports',
      description: ar
        ? 'ارفع ملفي الآيات والكلمات العثمانيين مع التحقق من بصمة SHA-256.'
        : 'Upload verified Uthmani JSON archives with SHA-256 integrity verification.',
      href: '/admin/imports',
      action: ar ? 'فتح الاستيراد' : 'Open imports',
      disablePrefetch: true
    },
    canUsers && {
      icon: Users,
      title: ar ? 'إدارة المستخدمين والأدوار' : 'Users & roles',
      description: ar
        ? 'دعوة المراجعين وتفعيل الحسابات وتوزيع صلاحيات النسخة المستقلة.'
        : 'Invite reviewers, toggle account status, and assign single-instance roles.',
      href: '/admin/users',
      action: ar ? 'إدارة المستخدمين' : 'Manage users',
      disablePrefetch: true
    }
  ].filter(Boolean) as Array<{
    icon: typeof Search;
    title: string;
    description: string;
    href: string;
    action: string;
    disablePrefetch: boolean;
  }>;

  return (
    <div className="container-shell space-y-6 py-6 md:py-8">
      <PageHeader
        eyebrow={
          ar
            ? 'مِداد · خادم المعرفة القرآنية المستقل'
            : 'Midad · Single-instance Quranic knowledge cloud'
        }
        title={ar ? 'لوحة المعلومات' : 'Dashboard'}
        description={
          currentUser
            ? ar
              ? `مرحباً ${currentUser.displayName}. راقب تغطية الفهرس والنشاط الأخير ومسارات العمل المتاحة لصلاحياتك.`
              : `Welcome back, ${currentUser.displayName}. Monitor corpus coverage, recent activity, and your permitted workflows.`
            : ar
              ? 'منصة موثقة للبحث القرآني وقراءة المصحف واستكشاف الأنماط النصية ومراجعة الصرف.'
              : 'Evidence-first platform for Quran search, reading, textual patterns, and scholarly review.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm">
              <Link href="/search">
                <Search className="size-4" />
                {ar ? 'البحث القرآني' : 'Search Quran'}
              </Link>
            </Button>
            <Button variant="outline" asChild size="sm">
              <Link href="/quran">
                <BookOpenText className="size-4" />
                {ar ? 'المصحف' : 'Reader'}
              </Link>
            </Button>
            {canImport ? (
              <Button variant="outline" asChild size="sm">
                <Link href="/admin/imports" prefetch={false}>
                  <Upload className="size-4" />
                  {ar ? 'استيراد' : 'Import'}
                </Link>
              </Button>
            ) : !currentUser ? (
              <Button variant="outline" asChild size="sm">
                <Link href="/review/morphology/login" prefetch={false}>
                  <LogIn className="size-4" />
                  {ar ? 'دخول المراجع' : 'Sign in'}
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />

      <Tabs defaultValue="overview" dir={ar ? 'rtl' : 'ltr'} className="space-y-5">
        <TabsList>
          <TabsTrigger value="overview">{ar ? 'نظرة عامة' : 'Overview'}</TabsTrigger>
          <TabsTrigger value="coverage">{ar ? 'تغطية المصحف' : 'Corpus coverage'}</TabsTrigger>
          <TabsTrigger value="activity">{ar ? 'النشاط الأخير' : 'Activity'}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          {/* 4-column shadcn-admin KPI grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              title={ar ? 'الآيات المفهرسة' : 'Indexed verses'}
              value={stats ? stats.verses.toLocaleString(numLocale) : '—'}
              subtitle={
                stats
                  ? ar
                    ? `${versesPct.toLocaleString('ar')}% من أصل ${stats.referenceVerses.toLocaleString('ar')} آية`
                    : `${versesPct}% of ${stats.referenceVerses.toLocaleString('en')} reference verses`
                  : ar
                    ? 'قاعدة البيانات غير متاحة'
                    : 'Database unavailable'
              }
              icon={<BookOpenText className="size-4" />}
              footer={<Progress value={versesPct} className="h-1.5" aria-label={ar ? 'نسبة تغطية الآيات' : 'Verse coverage'} />}
            />
            <KpiCard
              title={ar ? 'مواضع الكلمات' : 'Word occurrences'}
              value={stats ? stats.words.toLocaleString(numLocale) : '—'}
              subtitle={
                ar
                  ? 'مرتبطة بالدفعات المستوردة الموثقة'
                  : 'Tied to verified import batches'
              }
              icon={<Database className="size-4" />}
            />
            <KpiCard
              title={ar ? 'مراجعات صرفية معلّقة' : 'Pending reviews'}
              value={stats ? stats.pendingReviews.toLocaleString(numLocale) : '—'}
              subtitle={
                stats
                  ? ar
                    ? `${stats.reviewedAnalyses.toLocaleString('ar')} تحليل معتمد`
                    : `${stats.reviewedAnalyses.toLocaleString('en')} analyses reviewed`
                  : undefined
              }
              icon={<ClipboardCheck className="size-4" />}
            />
            <KpiCard
              title={ar ? 'مصادر الصرف والمجموعات' : 'Datasets & collections'}
              value={stats ? (stats.datasets + stats.collections).toLocaleString(numLocale) : '—'}
              subtitle={
                stats
                  ? ar
                    ? `${stats.approvedDatasets.toLocaleString('ar')} مصدر معتمد · ${stats.collections.toLocaleString('ar')} مجموعة منشورة`
                    : `${stats.approvedDatasets} approved · ${stats.collections} published collections`
                  : undefined
              }
              icon={<Scale className="size-4" />}
            />
          </div>

          {/* 7-column overview split (shadcn-admin signature layout) */}
          <div className="grid gap-4 lg:grid-cols-7">
            <Card className="gap-4 p-5 lg:col-span-4">
              <CardHeader className="p-0">
                <CardTitle className="text-base">
                  {ar ? 'تغطية الفهرس حسب مجموعات السور' : 'Corpus coverage by surah range'}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar
                    ? 'مقارنة عدد الآيات المفهرسة حالياً بإجمالي الآيات المرجعي عبر السور الـ 114.'
                    : 'Live indexed verse counts compared against the standard 114-surah reference totals.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0 pt-2">
                {stats ? (
                  <CorpusCoverageChart data={stats.coverageBuckets} locale={locale} />
                ) : (
                  <EmptyState
                    icon={<Database className="size-5 text-muted-foreground" />}
                    title={ar ? 'تعذر تحميل بيانات التغطية' : 'Coverage data unavailable'}
                  />
                )}
              </CardContent>
            </Card>

            <Card className="flex flex-col gap-4 p-5 lg:col-span-3">
              <CardHeader className="p-0">
                <CardTitle className="text-base">
                  {ar ? 'أحدث الأحداث' : 'Recent activity'}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar
                    ? 'عمليات الاستيراد وقرارات المراجعة وتحديثات التراخيص الفعلية.'
                    : 'Actual import batches, review decisions, and license updates.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 p-0">
                {!stats || stats.recentActivity.length === 0 ? (
                  <EmptyState
                    className="min-h-56 py-8"
                    icon={<History className="size-5 text-muted-foreground" />}
                    title={ar ? 'لا توجد أحداث مسجلة بعد' : 'No activity recorded yet'}
                    description={
                      ar
                        ? 'ستظهر هنا دفعات استيراد المصحف وقرارات المراجعة وتراخيص المصادر فور تسجيلها.'
                        : 'Import batches, review decisions, and license events appear here as they are recorded.'
                    }
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {stats.recentActivity.slice(0, 6).map((item) => (
                      <li key={`${item.kind}-${item.id}`} className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                        <Avatar className="mt-0.5 size-8 shrink-0 border border-border bg-muted/60">
                          <AvatarFallback className="bg-transparent">
                            {activityIcon(item.kind)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium text-foreground">
                              {ar ? item.titleAr : item.titleEn}
                            </p>
                            <Badge variant={statusBadgeVariant(item.status)} className="shrink-0 text-[10px]">
                              {item.status}
                            </Badge>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">{item.meta}</p>
                          <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {formatDateShort(item.timestamp, ar)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Secondary row: opening verse + quick workflows */}
          <div className="grid gap-4 lg:grid-cols-7">
            <Card className="flex flex-col justify-between gap-4 p-6 lg:col-span-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{ar ? 'سورة الفاتحة' : 'Al-Fatihah'}</span>
                <span className="font-mono tabular-nums">01:01</span>
              </div>
              <p className="quran-text my-4 text-center text-3xl leading-[2.2] text-foreground">
                بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
              </p>
              <div>
                <Separator className="mb-3" />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{ar ? 'نقطة انطلاق القارئ الموثق' : 'Reference opening verse'}</span>
                  <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                    <Link href="/quran?surah=1&ayah=1">
                      {ar ? 'افتح في القارئ' : 'Open in reader'}
                      <Arrow className="size-3.5" />
                    </Link>
                  </Button>
                </div>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-4">
              {workflows.slice(0, 4).map(({ icon: Icon, title, description, href, action, disablePrefetch }) => (
                <Card
                  key={href}
                  className="flex flex-col justify-between gap-3 p-5 transition-colors duration-150 hover:border-primary/40"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Icon className="size-4 text-primary" />
                      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">{description}</p>
                  </div>
                  <Button variant="link" size="sm" asChild className="h-auto w-fit px-0 text-xs">
                    <Link href={href} prefetch={disablePrefetch ? false : undefined}>
                      {action}
                      <Arrow className="size-3.5" />
                    </Link>
                  </Button>
                </Card>
              ))}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="coverage" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <KpiCard
              title={ar ? 'الآيات المكية المفهرسة' : 'Makkan verses indexed'}
              value={stats ? stats.makkanIndexed.toLocaleString(numLocale) : '—'}
              subtitle={
                stats
                  ? `${makkanPct}% · ${ar ? 'من أصل' : 'of'} ${stats.makkanTotal.toLocaleString(numLocale)}`
                  : undefined
              }
              footer={<Progress value={makkanPct} className="h-1.5" />}
            />
            <KpiCard
              title={ar ? 'الآيات المدنية المفهرسة' : 'Madinan verses indexed'}
              value={stats ? stats.madinanIndexed.toLocaleString(numLocale) : '—'}
              subtitle={
                stats
                  ? `${madinanPct}% · ${ar ? 'من أصل' : 'of'} ${stats.madinanTotal.toLocaleString(numLocale)}`
                  : undefined
              }
              footer={<Progress value={madinanPct} className="h-1.5" />}
            />
          </div>

          <Card className="p-5">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base">
                {ar ? 'تقدم فهرسة أطول السور' : 'Indexing progress (major surahs)'}
              </CardTitle>
              <CardDescription className="text-xs">
                {ar
                  ? 'نسبة الآيات المفهرسة لكل سورة مقارنة بعدد آياتها المرجعي.'
                  : 'Indexed verse counts compared to reference ayah totals per surah.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-0">
              {stats?.topSurahs.map((s) => {
                const pct = Math.min(100, Math.round((s.indexed / Math.max(1, s.total)) * 100));
                return (
                  <div key={s.number} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <Link
                        href={`/quran?surah=${s.number}`}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        <span className="me-2 font-mono text-muted-foreground tabular-nums">
                          {String(s.number).padStart(3, '0')}
                        </span>
                        {ar ? `سورة ${s.nameAr}` : `Surah ${s.nameEn}`}
                      </Link>
                      <span className="font-mono tabular-nums text-muted-foreground" dir="ltr">
                        {s.indexed} / {s.total} ({pct}%)
                      </span>
                    </div>
                    <Progress value={pct} className="h-1.5" />
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="activity" className="space-y-4">
          <Card className="p-5">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base">
                {ar ? 'سجل النشاط الكامل' : 'Full recent activity log'}
              </CardTitle>
              <CardDescription className="text-xs">
                {ar
                  ? 'آخر 12 حدثاً فعلياً من جداول الاستيراد والمراجعة والتراخيص.'
                  : 'Latest 12 real events across import batches, morphology reviews, and license governance.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {!stats || stats.recentActivity.length === 0 ? (
                <EmptyState
                  icon={<History className="size-5 text-muted-foreground" />}
                  title={ar ? 'لا يوجد نشاط مسجل بعد' : 'No activity recorded yet'}
                  description={
                    ar
                      ? 'لا يعرض النظام أي أحداث وهمية؛ ستظهر السجلات هنا بمجرد تنفيذ عمليات حقيقية.'
                      : 'No synthetic events are shown; real database records appear here automatically.'
                  }
                />
              ) : (
                <ul className="divide-y divide-border">
                  {stats.recentActivity.map((item) => (
                    <li key={`${item.kind}-${item.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar className="size-9 shrink-0 border border-border bg-muted/60">
                          <AvatarFallback className="bg-transparent">
                            {activityIcon(item.kind)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {ar ? item.titleAr : item.titleEn}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{item.meta}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant={statusBadgeVariant(item.status)} className="text-[11px]">
                          {item.status}
                        </Badge>
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                          {formatDateShort(item.timestamp, ar)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
