import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ArrowLeft, ArrowRight, Fingerprint } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/shared';

type Occurrence = {
  root_id: string;
  root_text: string;
  word_occurrence_id: string;
  word_text: string;
  word_position: number;
  surah_number: number;
  ayah_number: number;
  part_of_speech: string | null;
  features: Record<string, unknown> | null;
};

async function getRoot(id: string): Promise<{ root: string | null; occurrences: Occurrence[] } | null> {
  try {
    const base = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
    const r = await fetch(`${base}/v1/roots/${id}/occurrences`, { cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as { root: string | null; occurrences: Occurrence[] };
  } catch {
    return null;
  }
}

export default async function RootPage({ params }: { params: Promise<{ locale: string; rootId: string }> }) {
  const { locale, rootId } = await params;
  const ar = locale === 'ar';
  const t = await getTranslations('common');
  const data = await getRoot(rootId);
  if (!data) notFound();
  const BackArrow = ar ? ArrowRight : ArrowLeft;

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/search">
          <BackArrow className="size-4" />
          {ar ? 'العودة إلى البحث' : 'Back to search'}
        </Link>
      </Button>

      <PageHeader
        eyebrow={ar ? 'الجذر القرآني' : 'Quranic root'}
        title={data.root ?? (ar ? 'الجذر' : 'Root')}
        titleClassName="quran-text text-3xl md:text-4xl"
        description={
          ar
            ? 'الكلمات والمواضع التي ترتبط بهذا الجذر وفق التحليلات المعتمدة.'
            : 'Words and Quranic locations associated with this root through reviewed analyses.'
        }
        actions={
          <Badge variant="outline" className="font-mono text-xs tabular-nums">
            {ar ? `عدد المواضع: ${data.occurrences.length}` : `Occurrences: ${data.occurrences.length}`}
          </Badge>
        }
      />

      {data.occurrences.length === 0 ? (
        <Card className="p-0">
          <EmptyState
            icon={<Fingerprint className="size-5 text-muted-foreground" />}
            title={ar ? 'لا توجد مواضع معتمدة لهذا الجذر بعد.' : 'No reviewed occurrences are available for this root yet.'}
          />
        </Card>
      ) : (
        <Card className="divide-y divide-border overflow-hidden p-0">
          {data.occurrences.map((item, index) => (
            <div
              key={`${item.word_occurrence_id}-${index}`}
              className="flex flex-col gap-2 p-4 transition-colors duration-150 hover:bg-muted sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="quran-text text-xl text-foreground">{item.word_text}</p>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  {ar
                    ? `السورة ${item.surah_number} · الآية ${item.ayah_number} · الكلمة ${item.word_position}`
                    : `Surah ${item.surah_number} · Ayah ${item.ayah_number} · Word ${item.word_position}`}
                </p>
              </div>
              <Button variant="link" size="sm" asChild className="h-auto w-fit px-0 text-xs">
                <Link href={`/words/${item.word_occurrence_id}`}>
                  {ar ? 'عرض التحليل' : 'View analysis'}
                </Link>
              </Button>
            </div>
          ))}
        </Card>
      )}
      <p className="text-xs text-muted-foreground">{t('source')}</p>
    </div>
  );
}
