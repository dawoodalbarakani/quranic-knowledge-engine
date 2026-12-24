import { useTranslations } from 'next-intl';
export function SiteFooter() {
  const t = useTranslations('common');
  return <footer className="mt-24 border-t border-border"><div className="container-shell flex flex-col gap-3 py-8 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between"><span>© {new Date().getFullYear()} Midad · QKE</span><p>{t('footer')}</p></div></footer>;
}
