import { useTranslations } from 'next-intl';
import { SearchPanel } from '@/components/search/search-panel';
export default function SearchPage() { const t=useTranslations('search'); return <div className="container-shell py-12 md:py-16"><div className="mb-9 max-w-2xl"><p className="text-xs font-semibold tracking-[.16em] text-muted-foreground">QURAN TEXT EXPLORER</p><h1 className="mt-3 font-serif text-3xl font-semibold md:text-4xl">{t('title')}</h1><p className="mt-3 text-sm leading-7 text-muted-foreground md:text-base">{t('description')}</p></div><SearchPanel/></div>; }
