import { ArrowLeft, ArrowRight, BookOpen, Fingerprint, Search, Shapes } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function HomePage() {
  const t = useTranslations('home');
  const locale = useLocale();
  const Arrow = locale === 'ar' ? ArrowLeft : ArrowRight;
  return <div>
    <section className="container-shell grid gap-12 pb-20 pt-16 md:grid-cols-[1.1fr_.9fr] md:items-center md:pb-28 md:pt-24">
      <div className="max-w-2xl">
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground"><span className="size-1.5 rounded-full bg-amber-600" />{t('eyebrow')}</div>
        <h1 className="font-serif text-4xl leading-[1.45] font-semibold tracking-tight md:text-6xl md:leading-[1.35]">{t('title')}</h1>
        <p className="mt-6 max-w-xl text-base leading-8 text-muted-foreground md:text-lg">{t('description')}</p>
        <div className="mt-9 flex flex-wrap gap-3"><Button size="lg" asChild><Link href="/search">{t('searchAction')}<Arrow /></Link></Button><Button size="lg" variant="outline" asChild><Link href="/collections">{t('explore')}</Link></Button></div>
      </div>
      <div className="relative mx-auto w-full max-w-[440px]">
        <div className="absolute -inset-5 rounded-[2rem] bg-accent/10 blur-2xl" />
        <div className="relative overflow-hidden rounded-[1.75rem] border border-border bg-card p-8 shadow-sm md:p-10">
          <div className="flex items-center justify-between text-xs text-muted-foreground"><span>ٱلْقُرْآنُ الْكَرِيمُ</span><span>01 : 01</span></div>
          <div className="my-12 text-center"><p className="quran-text text-4xl leading-[2.2] md:text-5xl">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p><div className="mx-auto mt-8 h-px w-20 bg-accent" /><p className="mt-5 text-xs tracking-[.18em] text-muted-foreground">AL-FATIHAH · 1</p></div>
          <div className="flex items-center justify-between border-t border-border pt-5 text-xs text-muted-foreground"><span>Quranic text exploration</span><BookOpen className="size-4" /></div>
        </div>
      </div>
    </section>
    <section className="border-y border-border bg-card/60 py-16 md:py-20"><div className="container-shell"><div className="max-w-xl"><p className="text-xs font-semibold tracking-[.16em] text-muted-foreground">DISCOVER · SEARCH · TRACE</p><h2 className="mt-3 font-serif text-3xl font-semibold md:text-4xl">{t('featuresTitle')}</h2></div>
      <div className="mt-10 grid gap-5 md:grid-cols-3">
        {[{icon:Search,title:t('featureSearch'),description:t('featureSearchText'),href:'/search' as const},{icon:Fingerprint,title:t('featureRoots'),description:t('featureRootsText'),href:'/search' as const},{icon:Shapes,title:t('featurePatterns'),description:t('featurePatternsText'),href:'/collections' as const}].map(({icon:Icon,title,description,href},index)=><Card key={title} className="border-transparent bg-background shadow-none"><CardHeader className="p-7"><span className="mb-6 grid size-11 place-items-center rounded-xl bg-secondary text-primary"><Icon className="size-5" /></span><span className="text-xs text-muted-foreground">0{index+1}</span><CardTitle className="mt-1 font-serif text-xl">{title}</CardTitle><CardDescription>{description}</CardDescription><Button className="mt-5 w-fit" variant="link" asChild><Link href={href}>{locale==='ar'?'استكشف':'Explore'}<Arrow /></Link></Button></CardHeader></Card>)}
      </div></div></section>
  </div>;
}
