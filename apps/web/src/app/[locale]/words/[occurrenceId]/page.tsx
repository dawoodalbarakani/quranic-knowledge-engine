import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ArrowLeft, ArrowRight, BookOpenText, Fingerprint } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/shared';

type Analysis = {
  analysis_id: string;
  part_of_speech: string | null;
  features: Record<string, unknown> | null;
  review_status: string;
  root_id: string | null;
  root_text: string | null;
  lemma_id: string | null;
  lemma_text: string | null;
};

async function getAnalyses(id: string): Promise<Analysis[] | null> {
  try {
    const base = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
    const r = await fetch(`${base}/v1/words/${id}/analyses`, { cache: 'no-store' });
    if (!r.ok) return null;
    const data = (await r.json()) as { analyses: Analysis[] };
    return data.analyses;
  } catch {
    return null;
  }
}

export default async function WordAnalysesPage({
  params
}: {
  params: Promise<{ locale: string; occurrenceId: string }>;
}) {
  const { locale, occurrenceId } = await params;
  const ar = locale === 'ar';
  const t = await getTranslations('common');
  const analyses = await getAnalyses(occurrenceId);
  if (analyses === null) notFound();
  const BackArrow = ar ? ArrowRight : ArrowLeft;

  const statusLabel = (s: string) =>
    ({
      unreviewed: ar ? 'بانتظار المراجعة' : 'Unreviewed',
      suggested: ar ? 'مقترح' : 'Suggested',
      reviewed: ar ? 'معتمد' : 'Reviewed',
      rejected: ar ? 'مرفوض' : 'Rejected'
    })[s] ?? s;

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/search">
          <BackArrow className="size-4" />
          {ar ? 'العودة إلى البحث' : 'Back to search'}
        </Link>
      </Button>

      <PageHeader
        eyebrow={ar ? 'الصرف العربي' : 'Word morphology'}
        title={ar ? 'التحليلات الصرفية' : 'Morphological analyses'}
        description={<span className="font-mono text-xs" dir="ltr">{occurrenceId}</span>}
      />

      {analyses.length === 0 ? (
        <Card className="p-0">
          <EmptyState
            icon={<BookOpenText className="size-5 text-muted-foreground" />}
            title={ar ? 'لا توجد تحليلات صرفية موثقة لهذه الكلمة حتى الآن.' : 'No sourced morphological analyses are available for this word yet.'}
          />
        </Card>
      ) : (
        <Card className="divide-y divide-border overflow-hidden p-0">
          {analyses.map((a) => (
            <article key={a.analysis_id} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-foreground">
                  {a.lemma_text ?? (ar ? 'تحليل صرفي' : 'Morphological analysis')}
                </h2>
                <Badge variant={a.review_status === 'reviewed' ? 'default' : 'outline'}>
                  {statusLabel(a.review_status)}
                </Badge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{a.part_of_speech ?? '—'}</p>
              {a.review_status === 'reviewed' && a.root_id && a.root_text && (
                <Button variant="outline" size="sm" asChild className="mt-4">
                  <Link href={`/roots/${a.root_id}`}>
                    <Fingerprint className="size-3.5" />
                    {ar ? 'استكشاف الجذر' : 'Explore root'}: <span className="quran-text text-base">{a.root_text}</span>
                  </Link>
                </Button>
              )}
            </article>
          ))}
        </Card>
      )}
      <p className="text-xs text-muted-foreground">{t('source')}</p>
    </div>
  );
}
