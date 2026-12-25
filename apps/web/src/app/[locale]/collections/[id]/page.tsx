import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ArrowLeft, ArrowRight, Shapes } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/shared';

type Verse = { surah_number: number; ayah_number: number; match_excerpt: string | null; text_original: string };

async function getVerses(id: string): Promise<Verse[] | null> {
  try {
    const base = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
    const response = await fetch(`${base}/v1/collections/${id}/verses`, { next: { revalidate: 60 } });
    if (!response.ok) return null;
    const data = (await response.json()) as { verses: Verse[] };
    return data.verses;
  } catch {
    return null;
  }
}

export default async function CollectionDetailPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  const ar = locale === 'ar';
  const t = await getTranslations('collections');
  const verses = await getVerses(id);
  if (verses === null) notFound();
  const BackArrow = ar ? ArrowRight : ArrowLeft;

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/collections">
          <BackArrow className="size-4" />
          {ar ? 'كل المجموعات' : 'All collections'}
        </Link>
      </Button>
      <PageHeader
        eyebrow={ar ? 'مجموعة أنماط' : 'Pattern collection'}
        title={ar ? 'آيات المجموعة' : 'Collection verses'}
      />
      {verses.length === 0 ? (
        <Card className="p-0">
          <EmptyState
            icon={<Shapes className="size-5 text-muted-foreground" />}
            title={t('empty')}
          />
        </Card>
      ) : (
        <Card className="divide-y divide-border overflow-hidden p-0">
          {verses.map((verse, index) => (
            <article key={`${verse.surah_number}:${verse.ayah_number}:${index}`} className="p-5">
              <p className="mb-2 text-xs tabular-nums text-muted-foreground">
                {t('verse', { surah: verse.surah_number, ayah: verse.ayah_number })}
              </p>
              <p className="quran-text text-xl leading-[2.2] text-foreground">{verse.text_original}</p>
            </article>
          ))}
        </Card>
      )}
    </div>
  );
}
