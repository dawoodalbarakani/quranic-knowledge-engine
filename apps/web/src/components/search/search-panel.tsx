'use client';
import { useState, type FormEvent } from 'react';
import { Search, SlidersHorizontal, BookText, Languages } from 'lucide-react';
import { useTranslations, useLocale } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Card } from '@/components/ui/card';
type SearchResult = { source_record_key: string; surah_number: number; ayah_number: number; word_position?: number; text_original: string; word_occurrence_id?: string | null; relevance?: number };
type SearchResponse = { results: SearchResult[]; pagination: { limit: number; offset: number } };
const apiBase = process.env.NEXT_PUBLIC_QKE_API_URL ?? 'http://localhost:3000';
export function SearchPanel() {
 const t=useTranslations('search'); const locale=useLocale();
 const [query,setQuery]=useState(''); const [mode,setMode]=useState('contains'); const [scope,setScope]=useState<'verses'|'words'>('verses'); const [normalize,setNormalize]=useState(true); const [surah,setSurah]=useState(''); const [fromAyah,setFromAyah]=useState(''); const [toAyah,setToAyah]=useState(''); const [loading,setLoading]=useState(false); const [error,setError]=useState(false); const [results,setResults]=useState<SearchResult[]|null>(null);
 async function submit(event:FormEvent<HTMLFormElement>) { event.preventDefault(); if(!query.trim())return; setLoading(true);setError(false);setResults(null); const params=new URLSearchParams({q:query.trim(),mode,normalize:String(normalize),limit:'50'}); if(surah)params.set('surah',surah);if(fromAyah)params.set('fromAyah',fromAyah);if(toAyah)params.set('toAyah',toAyah); try { const response=await fetch(`${apiBase}/v1/search${scope==='words'?'/words':''}?${params}`,{cache:'no-store'});if(!response.ok)throw new Error('Search failed');const data=await response.json() as SearchResponse;setResults(data.results??[]); } catch {setError(true);} finally {setLoading(false);} }
 return <div className="grid gap-8 lg:grid-cols-[300px_1fr]">
  <Card className="h-fit p-6 md:p-7"><form onSubmit={submit} className="space-y-5">
   <div><label htmlFor="q" className="mb-2 block text-sm font-medium">{t('query')}</label><Input id="q" value={query} onChange={e=>setQuery(e.target.value)} placeholder={t('placeholder')} required autoComplete="off"/></div>
   <div><label htmlFor="scope" className="mb-2 block text-sm font-medium">{locale==='ar'?'نطاق البحث':'Search in'}</label><Select id="scope" value={scope} onChange={e=>{setScope(e.target.value as 'verses'|'words');setMode('contains');}}><option value="verses">{t('verses')}</option><option value="words">{t('words')}</option></Select></div>
   <div><label htmlFor="mode" className="mb-2 block text-sm font-medium">{t('mode')}</label><Select id="mode" value={mode} onChange={e=>setMode(e.target.value)}><option value="contains">{t('contains')}</option><option value="exact">{t('exact')}</option><option value="phrase">{t('phrase')}</option>{scope==='verses'&&<option value="word">{t('word')}</option>}</Select></div>
   <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" checked={normalize} onChange={e=>setNormalize(e.target.checked)} className="size-4 accent-primary"/>{t('normalize')}</label>
   <div className="border-t border-border pt-5"><div className="mb-3 flex items-center gap-2 text-sm font-medium"><SlidersHorizontal className="size-4"/>{locale==='ar'?'تصفية النتائج':'Refine results'}</div><div className="space-y-3"><div><label htmlFor="surah" className="mb-1.5 block text-xs text-muted-foreground">{t('surah')}</label><Input id="surah" type="number" min="1" max="114" value={surah} onChange={e=>setSurah(e.target.value)}/></div><div className="grid grid-cols-2 gap-2"><div><label htmlFor="from" className="mb-1.5 block text-xs text-muted-foreground">{t('from')}</label><Input id="from" type="number" min="1" value={fromAyah} onChange={e=>setFromAyah(e.target.value)}/></div><div><label htmlFor="to" className="mb-1.5 block text-xs text-muted-foreground">{t('to')}</label><Input id="to" type="number" min="1" value={toAyah} onChange={e=>setToAyah(e.target.value)}/></div></div></div></div>
   <Button type="submit" className="w-full" disabled={loading||!query.trim()}>{loading?t('loading'):<><Search className="size-4"/>{t('submit')}</>}</Button>
  </form></Card>
  <section aria-live="polite" className="min-w-0"><div className="mb-5 flex items-center justify-between gap-3"><h2 className="font-serif text-2xl font-semibold">{t('results')}</h2>{results&&<span className="text-sm text-muted-foreground">{t('count',{count:results.length})}</span>}</div>
   {loading&&<div className="surface flex min-h-48 items-center justify-center text-sm text-muted-foreground">{t('loading')}</div>}
   {error&&<div role="alert" className="surface p-6 text-sm text-destructive">{t('error')}</div>}
   {results?.length===0&&<div className="surface flex min-h-48 flex-col items-center justify-center p-8 text-center"><Search className="mb-4 size-8 text-muted-foreground"/><p className="font-medium">{t('noResults')}</p></div>}
   {results&&results.length>0&&<div className="space-y-3">{results.map((item,index)=><Card key={`${item.source_record_key}-${index}`} className="p-5 md:p-6"><div className="mb-3 flex items-center justify-between gap-3"><span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium">{t('position',{surah:item.surah_number,ayah:item.ayah_number})}</span><span className="text-xs text-muted-foreground">#{index+1}</span></div><p className="quran-text text-xl leading-[2.1] md:text-2xl">{item.text_original}</p>{item.word_occurrence_id&&<div className="mt-4 border-t border-border pt-3"><a className="inline-flex items-center gap-2 text-xs font-medium text-primary hover:underline" href={`/${locale}/words/${item.word_occurrence_id}`}><BookText className="size-3.5"/>{locale==='ar'?'استكشاف التحليل الصرفي':'Explore morphology'}</a></div>}</Card>)}</div>}
   {results===null&&!loading&&!error&&<div className="surface flex min-h-64 flex-col items-center justify-center p-8 text-center"><div className="mb-4 grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><Languages className="size-6"/></div><p className="max-w-sm text-sm leading-7 text-muted-foreground">{locale==='ar'?'أدخل كلمة أو عبارة للبدء. يمكنك البحث في نص الآيات أو في كلمات المصحف بصورة مستقلة.':'Enter a word or phrase to begin. Search verse text or individual Quranic words independently.'}</p></div>}
  </section>
 </div>;
}
