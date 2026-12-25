import { ArrowLeft, ArrowRight, ClipboardCheck, Scale, Search, Shapes } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { StatStrip } from '@/components/shared';
import { getDb } from '@/lib/qke-db';

export const dynamic = 'force-dynamic';

async function getWorkspaceSummary() {
  try {
    const db = getDb();
    const [verses, words, datasets, reviews, collections] = await Promise.all([
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_search_verse_documents'),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM quran_word_occurrences'),
      db.query<{ c: number | string }>('SELECT COUNT(*) AS c FROM qke_morphology_source_datasets'),
      db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM word_analyses WHERE review_status IN ('unreviewed', 'suggested')"),
      db.query<{ c: number | string }>("SELECT COUNT(*) AS c FROM qke_pattern_collections WHERE review_status IN ('approved', 'published')")
    ]);
    return {
      verses: Number(verses.rows[0]?.c ?? 0),
      words: Number(words.rows[0]?.c ?? 0),
      datasets: Number(datasets.rows[0]?.c ?? 0),
      pendingReviews: Number(reviews.rows[0]?.c ?? 0),
      collections: Number(collections.rows[0]?.c ?? 0)
    };
  } catch {
    return null;
  }
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const t = await getTranslations('home');
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const summary = await getWorkspaceSummary();

  const metrics = [
    { label: ar ? 'الآيات المفهرسة' : 'Indexed verses', value: summary ? summary.verses : '—' },
    { label: ar ? 'مواضع الكلمات' : 'Word occurrences', value: summary ? summary.words : '—' },
    { label: ar ? 'مجموعات الأنماط المنشورة' : 'Published collections', value: summary ? summary.collections : '—' },
    { label: ar ? 'مصادر الصرف المسجلة' : 'Source datasets', value: summary ? summary.datasets : '—' }
  ];

  const workflows = [
    {
      index: '01',
      icon: Search,
      title: t('featureSearch'),
      description: t('featureSearchText'),
      href: '/search' as const,
      action: ar ? 'فتح البحث' : 'Open search'
    },
    {
      index: '02',
      icon: Shapes,
      title: t('featurePatterns'),
      description: t('featurePatternsText'),
      href: '/collections' as const,
      action: ar ? 'عرض المجموعات' : 'View collections'
    },
    {
      index: '03',
      icon: ClipboardCheck,
      title: ar ? 'مراجعة التحليلات الصرفية' : 'Morphology review queue',
      description: ar
        ? 'تحقق من إسناد الكلمات والجذور والإحالات المصدرية قبل اعتماد أي تحليل.'
        : 'Inspect word provenance, lemmas, roots, and citations before recording decisions.',
      href: '/review/morphology' as const,
      action: ar ? 'فتح طابور المراجعة' : 'Open review queue'
    },
    {
      index: '04',
      icon: Scale,
      title: ar ? 'حوكمة تراخيص المصادر' : 'Source license governance',
      description: ar
        ? 'سجّل مجموعات البيانات المرشحة ووثّق شروط الاستخدام التجاري وإعادة التوزيع.'
        : 'Register candidate datasets and audit commercial-use and redistribution terms.',
      href: '/admin/morphology/licenses' as const,
      action: ar ? 'إدارة التراخيص' : 'Manage licenses'
    }
  ];

  return (
    <div className="container-shell py-8 md:py-10">
      <section className="grid items-stretch gap-6 lg:grid-cols-[1.25fr_0.75fr]">
        <Card className="flex flex-col justify-between gap-7 p-6 md:p-8">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              {t('eyebrow')} · {ar ? 'خادم معرفة مستقل' : 'Single-instance cloud workspace'}
            </p>
            <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-foreground md:text-4xl">
              {t('title')}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-7 text-muted-foreground [text-wrap:pretty] md:text-[15px]">
              {t('description')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" asChild>
              <Link href="/search">
                <Search className="size-4" />
                {t('searchAction')}
                <Arrow className="size-4" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/collections">{t('explore')}</Link>
            </Button>
          </div>
        </Card>

        <Card className="flex flex-col justify-between gap-0 p-6 md:p-8">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{ar ? 'سورة الفاتحة' : 'Al-Fatihah'}</span>
            <span className="font-mono tabular-nums">01:01</span>
          </div>
          <div className="my-8 text-center">
            <p className="quran-text text-3xl leading-[2.2] text-foreground md:text-[34px]">
              بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
            </p>
          </div>
          <div>
            <Separator className="mb-4" />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{ar ? 'نقطة انطلاق استكشاف النص القرآني' : 'Reference opening verse'}</span>
              <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                <Link href="/quran">{ar ? 'المصحف' : 'Browse'}</Link>
              </Button>
            </div>
          </div>
        </Card>
      </section>

      <StatStrip
        items={metrics}
        locale={locale}
        ariaLabel={ar ? 'ملخص قاعدة البيانات' : 'Database summary'}
        className="mt-6"
      />

      <section className="mt-10 space-y-4">
        <div className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">{t('featuresTitle')}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {ar
                ? 'انتقل مباشرة إلى مسارات البحث والمراجعة وحوكمة البيانات.'
                : 'Jump directly into search, scholarly review, and license governance workflows.'}
            </p>
          </div>
          <Separator />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {workflows.map(({ index, icon: Icon, title, description, href, action }) => (
            <Card key={href} className="flex flex-col justify-between gap-4 p-5 transition-colors duration-150 hover:border-primary/40">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Icon className="size-4 text-primary" />
                    <h3 className="text-sm font-semibold text-foreground">{title}</h3>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">{index}</span>
                </div>
                <p className="mt-2.5 text-sm leading-6 text-muted-foreground">{description}</p>
              </div>
              <Button variant="link" size="sm" asChild className="h-auto w-fit px-0 text-xs">
                <Link href={href}>
                  {action}
                  <Arrow className="size-3.5" />
                </Link>
              </Button>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
