import { getTranslations } from 'next-intl/server';
import { ArrowLeft, ArrowRight, Shapes } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { EmptyState, PageHeader, StatusAlert } from '@/components/shared';

type Collection = {
  id: string;
  slug: string;
  title_ar: string;
  title_en: string;
  description: string | null;
  collection_kind: string;
  pattern_original: string;
};

async function getCollections(): Promise<Collection[] | null> {
  try {
    const base = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
    const response = await fetch(`${base}/v1/collections`, { next: { revalidate: 60 } });
    if (!response.ok) return null;
    const data = (await response.json()) as { collections: Collection[] };
    return data.collections;
  } catch {
    return null;
  }
}

export default async function CollectionsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const t = await getTranslations('collections');
  const rows = await getCollections();
  const Arrow = ar ? ArrowLeft : ArrowRight;

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={ar ? 'الأنماط النصية' : 'Textual patterns'}
        title={t('title')}
        description={t('description')}
      />

      {rows === null ? (
        <StatusAlert tone="error">
          {ar ? 'تعذر الاتصال بخدمة المجموعات.' : 'Could not connect to the collections service.'}
        </StatusAlert>
      ) : rows.length === 0 ? (
        <Card className="p-0">
          <EmptyState
            icon={<Shapes className="size-5 text-muted-foreground" />}
            title={t('empty')}
            description={
              ar
                ? 'لا تظهر هنا إلا المجموعات التي استكملت المراجعة العلمية واعتماد النشر.'
                : 'Only pattern collections that have completed scholarly review and approval appear here.'
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <Link key={row.id} href={`/collections/${row.id}`} className="group">
              <Card className="flex h-full flex-col justify-between gap-4 p-5 transition-colors duration-150 group-hover:border-primary/40">
                <div>
                  <p className="text-xs text-muted-foreground">{row.collection_kind}</p>
                  <CardTitle className="mt-1.5 text-base">{ar ? row.title_ar : row.title_en}</CardTitle>
                  <CardDescription className="mt-2">{row.description ?? row.pattern_original}</CardDescription>
                  <p className="quran-text mt-4 text-lg leading-9 text-foreground">{row.pattern_original}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                  {t('open')}
                  <Arrow className="size-3.5" />
                </span>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
