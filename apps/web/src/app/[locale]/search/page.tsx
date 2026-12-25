import { Suspense } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { SearchPanel } from '@/components/search/search-panel';
import { PageHeader } from '@/components/shared';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

export default function SearchPage() {
  const t = useTranslations('search');
  const locale = useLocale();
  const ar = locale === 'ar';
  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={ar ? 'مستكشف النص القرآني' : 'Quran text explorer'}
        title={t('title')}
        description={t('description')}
      />
      <Suspense
        fallback={
          <Card className="flex min-h-48 items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
            <Spinner className="size-4" />
            <span>{t('loading')}</span>
          </Card>
        }
      >
        <SearchPanel />
      </Suspense>
    </div>
  );
}
