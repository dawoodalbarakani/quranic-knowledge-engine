'use client';
import { BookOpenText, ClipboardCheck, Languages, Search, Shapes } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';

export function SiteHeader() {
  const t = useTranslations('navigation');
  const locale = useLocale();
  const pathname = usePathname();
  const otherLocale = locale === 'ar' ? 'en' : 'ar';
  const links = [
    { href: '/' as const, label: t('home'), icon: BookOpenText },
    { href: '/search' as const, label: t('search'), icon: Search },
    { href: '/collections' as const, label: t('collections'), icon: Shapes },
    { href: '/quran' as const, label: t('quran'), icon: BookOpenText },
    { href: '/review/morphology' as const, label: locale === 'ar' ? 'المراجعة' : 'Review', icon: ClipboardCheck }
  ];
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-xl">
      <div className="container-shell flex h-[76px] items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3" aria-label="QKE home">
          <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground"><BookOpenText className="size-5" /></span>
          <span><span className="block text-lg font-semibold tracking-tight">{locale === 'ar' ? 'مِداد' : 'Midad'}</span><span className="block text-[10px] tracking-[.16em] text-muted-foreground">QURANIC KNOWLEDGE ENGINE</span></span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
          {links.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={pathname === href || (href !== '/' && pathname.startsWith(href)) ? 'page' : undefined} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${pathname === href ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon className="size-4" />{label}</Link>)}
        </nav>
        <Button variant="outline" size="sm" asChild>
          <Link href={pathname} locale={otherLocale} aria-label={otherLocale === 'ar' ? 'Switch to Arabic' : 'Switch to English'}><Languages className="size-4" />{otherLocale === 'ar' ? 'العربية' : 'English'}</Link>
        </Button>
      </div>
      <nav className="container-shell flex gap-1 overflow-x-auto pb-2 md:hidden" aria-label="Mobile navigation">
        {links.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs ${pathname === href ? 'bg-secondary text-foreground' : 'text-muted-foreground'}`}><Icon className="size-4" />{label}</Link>)}
      </nav>
    </header>
  );
}
