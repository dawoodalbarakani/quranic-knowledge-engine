import { notFound } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  Search,
  Shapes
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, HighlightedText, PageHeader } from '@/components/shared';
import { formatNumber } from '@/lib/format';
import { getDb } from '@/lib/qke-db';
import { collectionKindLabel, matchingStrategyLabel } from '@/lib/qke-patterns';
import { getSurahMeta } from '@/lib/qke-surahs';
import { isUuid } from '@/lib/qke-validation';

export const dynamic = 'force-dynamic';

type CollectionMeta = {
  id: string;
  title_ar: string;
  title_en: string | null;
  description: string | null;
  collection_kind: string;
  matching_strategy: string;
  pattern_original: string;
  pattern_normalized: string | null;
  token_count: number | null;
  review_status: string;
  parent_collection_id: string | null;
  parent_title_ar: string | null;
};

type VerseRow = {
  surah_number: number | string;
  ayah_number: number | string;
  match_excerpt: string | null;
  text_original: string;
};

export default async function CollectionDetailPage({
  params
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const ar = locale === 'ar';
  if (!isUuid(id)) notFound();

  let collection: CollectionMeta | null = null;
  let verses: VerseRow[] = [];
  let children: { id: string; title_ar: string; pattern_original: string; token_count: number | null }[] = [];
  try {
    const db = getDb();
    const [metaRes, versesRes] = await Promise.all([
      db.query<CollectionMeta>(
        `SELECT pc.id,pc.title_ar,pc.title_en,pc.description,pc.collection_kind,
                pc.matching_strategy,pc.pattern_original,pc.pattern_normalized,
                pc.token_count,pc.review_status,pc.parent_collection_id,
                parent.title_ar AS parent_title_ar
         FROM qke_pattern_collections pc
         LEFT JOIN qke_pattern_collections parent ON parent.id=pc.parent_collection_id
         WHERE pc.id=$1 AND pc.review_status IN ('approved','published')`,
        [id]
      ),
      db.query<VerseRow>(
        `SELECT v.surah_number,v.ayah_number,v.match_excerpt,v.text_original
         FROM (
           SELECT cv.surah_number,cv.ayah_number,cv.match_excerpt,d.text_original,cv.position
           FROM qke_pattern_collection_verses cv
           JOIN qke_search_verse_documents d
             ON d.import_batch_id=cv.import_batch_id AND d.source_record_key=cv.source_record_key
           WHERE cv.collection_id=$1
           UNION ALL
           SELECT qv.surah_number,qv.ayah_number,qv.match_excerpt,qv.match_excerpt AS text_original,qv.position
           FROM qke_pattern_collection_qul_verses qv WHERE qv.collection_id=$1
         ) v ORDER BY v.position`,
        [id]
      )
    ]);
    const childrenRes = await db.query<{ id: string; title_ar: string; pattern_original: string; token_count: number | null }>(
      `SELECT id,title_ar,pattern_original,token_count
       FROM qke_pattern_collections
       WHERE parent_collection_id=$1 AND review_status IN ('approved','published')
       ORDER BY token_count,title_ar`, [id]
    );
    collection = metaRes.rows[0] ?? null;
    verses = versesRes.rows;
    children = childrenRes.rows;
  } catch {
    notFound();
  }

  if (!collection) notFound();
  const BackArrow = ar ? ArrowRight : ArrowLeft;
  const searchMode = collection.matching_strategy === 'manual' ? 'contains' : 'phrase';

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/collections">
          <BackArrow className="size-4" />
          {ar ? 'كل المجموعات' : 'All collections'}
        </Link>
      </Button>

      <PageHeader
        eyebrow={collectionKindLabel(collection.collection_kind, ar)}
        title={ar ? collection.title_ar : (collection.title_en || collection.title_ar)}
        description={collection.description ?? undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs tabular-nums">
              {formatNumber(verses.length)} {ar ? 'آية' : 'verses'}
            </Badge>
            <Button variant="outline" size="sm" asChild>
              <Link
                href={`/search?q=${encodeURIComponent(collection.pattern_original)}&scope=verses&mode=${searchMode}&normalize=true`}
              >
                <Search className="size-4" />
                {ar ? 'فتح في البحث' : 'Open in search'}
              </Link>
            </Button>
          </div>
        }
      />

      {collection.parent_collection_id && (
        <Button variant="outline" size="sm" asChild>
          <Link href={`/collections/${collection.parent_collection_id}`}>
            {ar ? `المجموعة الرئيسية: ${collection.parent_title_ar ?? ''}` : 'Parent pattern group'}
          </Link>
        </Button>
      )}

      {children.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{ar ? 'المجموعات الفرعية' : 'Subgroups'}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {children.map((child) => (
              <Link key={child.id} href={`/collections/${child.id}`}>
                <Card className="space-y-2 p-4 transition-colors hover:border-primary/40">
                  <p className="font-semibold">{child.title_ar}</p>
                  <p className="quran-text text-lg leading-[2]" dir="rtl">{child.pattern_original}</p>
                  <p className="text-xs text-muted-foreground">
                    {child.token_count ?? ''} {ar ? 'كلمات' : 'tokens'}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-4 bg-muted/40 p-5 shadow-none">
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {ar ? 'النمط المعتمد' : 'Verified pattern'} ·{' '}
            {matchingStrategyLabel(collection.matching_strategy, ar)}
          </p>
          <p className="quran-text text-2xl leading-[2] text-foreground md:text-3xl" dir="rtl">
            {collection.pattern_original}
          </p>
        </div>
        {collection.token_count && (
          <Badge variant="secondary" className="font-mono text-xs tabular-nums">
            {formatNumber(collection.token_count)} {ar ? 'كلمات' : 'words'}
          </Badge>
        )}
      </Card>

      {verses.length === 0 ? (
        <Card className="p-0">
          <EmptyState
            icon={<Shapes className="size-5 text-muted-foreground" />}
            title={ar ? 'لا توجد آيات مرتبطة بهذه المجموعة' : 'No verses linked to this collection'}
          />
        </Card>
      ) : (
        <Card className="divide-y divide-border overflow-hidden p-0">
          {verses.map((verse, index) => {
            const surahNum = Number(verse.surah_number);
            const ayahNum = Number(verse.ayah_number);
            const meta = getSurahMeta(surahNum);
            return (
              <article
                key={`${surahNum}:${ayahNum}:${index}`}
                className="space-y-3 p-5 transition-colors duration-150 hover:bg-muted/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">
                      {meta ? (ar ? `سورة ${meta.nameAr}` : `Surah ${meta.nameEn}`) : `${surahNum}`}
                    </span>
                    <span className="font-mono tabular-nums" dir="ltr">
                      {String(surahNum).padStart(2, '0')}:{String(ayahNum).padStart(2, '0')}
                    </span>
                  </div>
                  <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                    <Link href={`/quran?surah=${surahNum}&ayah=${ayahNum}`}>
                      <BookOpenText className="size-3.5" />
                      {ar ? 'افتح في القارئ' : 'Open in reader'}
                    </Link>
                  </Button>
                </div>
                <p className="quran-text text-xl leading-[2.2] text-foreground md:text-2xl" dir="rtl">
                  <HighlightedText
                    text={verse.text_original}
                    query={collection.pattern_original}
                    normalize
                    mode="phrase"
                  />
                </p>
              </article>
            );
          })}
        </Card>
      )}
    </div>
  );
}
