import { useLocale, useTranslations } from 'next-intl';
import { Separator } from '@/components/ui/separator';

export function SiteFooter() {
  const t = useTranslations('common');
  const locale = useLocale();
  const ar = locale === 'ar';
  return (
    <footer className="mt-10 bg-card/50">
      <Separator />
      <div className="container-shell flex flex-col gap-2 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span>© {new Date().getUTCFullYear()} {ar ? 'مِداد · محرك المعرفة القرآنية' : 'Midad · QKE'}</span>
        <p>{t('footer')}</p>
      </div>
    </footer>
  );
}
