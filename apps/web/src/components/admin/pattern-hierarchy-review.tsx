'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ManagedCollection } from '@/components/admin/collections-workbench';
import { collectionStatusLabel } from '@/lib/qke-patterns';
import { formatNumber } from '@/lib/format';

type VerseMatch = { surah_number: number; ayah_number: number; match_excerpt: string | null; position: number };
type ReviewEvent = { id: string; previous_status: string | null; new_status: string; reviewer_label: string; rationale: string; created_at: string };

export function PatternHierarchyReview({ locale, collections }: { locale: string; collections: ManagedCollection[] }) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => ar ? aa : en;
  const [expanded, setExpanded] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [active, setActive] = useState<ManagedCollection | null>(null);
  const [verses, setVerses] = useState<VerseMatch[]>([]);
  const [events, setEvents] = useState<ReviewEvent[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');

  const children = useMemo(() => {
    const map = new Map<string | null, ManagedCollection[]>();
    for (const item of collections) {
      const parent = item.parent_collection_id ?? null;
      map.set(parent, [...(map.get(parent) ?? []), item]);
    }
    for (const rows of map.values()) rows.sort((a,b) => (a.token_count ?? 0)-(b.token_count ?? 0) || a.title_ar.localeCompare(b.title_ar,'ar'));
    return map;
  }, [collections]);

  const matching = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    if (!q) return new Set(collections.map(x => x.id));
    const visible = new Set<string>();
    const include = (item: ManagedCollection) => {
      const matches = [item.title_ar,item.title_en ?? '',item.pattern_original,item.review_status].some(v => v.toLocaleLowerCase().includes(q));
      if (matches) {
        visible.add(item.id);
        let parent = item.parent_collection_id;
        while (parent) {
          visible.add(parent);
          parent = collections.find(x => x.id === parent)?.parent_collection_id ?? null;
        }
      }
      for (const child of children.get(item.id) ?? []) include(child);
    };
    for (const root of children.get(null) ?? []) include(root);
    return visible;
  }, [search, collections, children]);

  async function inspect(item: ManagedCollection) {
    setActive(item); setLoadingDetails(true); setError('');
    try {
      const [v,h] = await Promise.all([
        fetch(`/api/admin/collections/${encodeURIComponent(item.id)}/verses?limit=100`, {cache:'no-store'}),
        fetch(`/api/admin/collections/${encodeURIComponent(item.id)}/reviews`, {cache:'no-store'})
      ]);
      const vd = await v.json(); const hd = await h.json();
      if (!v.ok) throw new Error(vd.error ?? 'Could not load matched verses.');
      if (!h.ok) throw new Error(hd.error ?? 'Could not load review history.');
      setVerses(vd.verses ?? []); setEvents(hd.events ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load details.'); }
    finally { setLoadingDetails(false); }
  }

  async function decide(ids: string[], status: string) {
    const rationale = window.prompt(t('Enter review rationale (at least 10 characters):','اكتب مبرر قرار المراجعة (10 أحرف على الأقل):'))?.trim() ?? '';
    if (rationale.length < 10) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const bulk = ids.length > 1;
      const response = await fetch(bulk ? '/api/admin/collections/bulk' : `/api/admin/collections/${encodeURIComponent(ids[0])}/decision`, {
        method: bulk ? 'POST' : 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify(bulk ? {ids, reviewStatus:status, rationale} : {reviewStatus:status, rationale}),
        cache:'no-store'
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Review decision failed.');
      setNotice(t(`Updated ${data.updated ?? 1} collection(s).`,`تم تحديث ${formatNumber(data.updated ?? 1)} مجموعة.`));
      setSelected([]);
      window.location.reload();
    } catch(e) { setError(e instanceof Error ? e.message : 'Review decision failed.'); }
    finally { setBusy(false); }
  }

  function toggle(id: string, checked: boolean) {
    setSelected(current => checked ? [...new Set([...current,id])] : current.filter(x => x !== id));
  }

  function renderTree(parentId: string | null): ReactNode {
    return (children.get(parentId) ?? []).filter(item => matching.has(item.id)).map(item => {
      const descendants = children.get(item.id) ?? [];
      const hasChildren = descendants.length > 0;
      return (
        <li key={item.id} className="min-w-0">
          <details open={expanded} className="group">
            <summary className="flex list-none items-start gap-2 rounded-lg px-2 py-2 hover:bg-muted/60 [&::-webkit-details-marker]:hidden">
              <input aria-label={t('Select collection','تحديد المجموعة')} type="checkbox" checked={selected.includes(item.id)} onChange={e => toggle(item.id,e.target.checked)} className="mt-1 size-4 shrink-0" />
              <span className="mt-0.5 w-4 shrink-0 text-muted-foreground">{hasChildren ? '⌄' : '·'}</span>
              <button type="button" className="min-w-0 flex-1 text-start" onClick={e => { e.preventDefault(); void inspect(item); }}>
                <span className="block truncate text-sm font-medium">{ar ? item.title_ar : (item.title_en || item.title_ar)}</span>
                <span dir="rtl" className="quran-text block truncate text-xs text-muted-foreground">{item.pattern_original}</span>
              </button>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatNumber(item.verse_count)}</span>
              <Badge variant={item.review_status === 'published' || item.review_status === 'approved' ? 'default' : item.review_status === 'rejected' ? 'destructive' : 'secondary'}>{collectionStatusLabel(item.review_status,ar)}</Badge>
            </summary>
            {hasChildren && <ul className="ms-5 border-s border-border ps-3">{renderTree(item.id)}</ul>}
          </details>
        </li>
      );
    });
  }

  return (
    <section className="space-y-4">
      <Card className="gap-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base">{t('Hierarchical review workbench','مساحة مراجعة الأنماط الهرمية')}</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setExpanded(x => !x)}>{expanded ? t('Collapse all','طي الكل') : t('Expand all','توسيع الكل')}</Button>
            <Button type="button" size="sm" variant="outline" disabled={!selected.length || busy} onClick={() => void decide(selected,'under_review')}>{t('Send to review','إحالة للمراجعة')} ({selected.length})</Button>
            <Button type="button" size="sm" disabled={!selected.length || busy} onClick={() => void decide(selected,'approved')}>{t('Approve selected','اعتماد المحدد')}</Button>
            <Button type="button" size="sm" variant="outline" disabled={!selected.length || busy} onClick={() => void decide(selected,'published')}>{t('Publish selected','نشر المحدد')}</Button>
            <Button type="button" size="sm" variant="destructive" disabled={!selected.length || busy} onClick={() => void decide(selected,'rejected')}>{t('Reject selected','رفض المحدد')}</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search title, pattern or status…','ابحث بالعنوان أو النمط أو الحالة…')} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
          <ul className="space-y-1">{renderTree(null)}</ul>
          {collections.some(x => x.parent_collection_id && !collections.some(p => p.id === x.parent_collection_id)) && (
            <div className="border-t pt-2">
              <p className="text-xs text-muted-foreground">{t('Orphaned groups','مجموعات يتيمة')}</p>
              <ul>{collections.filter(x => x.parent_collection_id && !collections.some(p => p.id === x.parent_collection_id)).map(x => <li key={x.id}><button className="text-sm underline" onClick={() => void inspect(x)}>{x.title_ar}</button></li>)}</ul>
            </div>
          )}
        </CardContent>
      </Card>

      {active && (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div><CardTitle className="text-base">{ar ? active.title_ar : active.title_en || active.title_ar}</CardTitle><p dir="rtl" className="quran-text mt-1 text-sm text-muted-foreground">{active.pattern_original}</p></div>
            <Button size="sm" variant="ghost" onClick={() => setActive(null)}>{t('Close','إغلاق')}</Button>
          </CardHeader>
          <CardContent className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t('Matched verses','الآيات المطابقة')} ({formatNumber(active.verse_count)})</h3>
              {loadingDetails ? <p className="text-sm text-muted-foreground">{t('Loading…','جارٍ التحميل…')}</p> : verses.length ? <ol className="max-h-96 space-y-2 overflow-auto">{verses.map(v => <li key={v.position} className="rounded-md border p-2"><span className="me-2 text-xs text-muted-foreground">{v.surah_number}:{v.ayah_number}</span><span dir="rtl" className="quran-text text-sm">{v.match_excerpt}</span></li>)}</ol> : <p className="text-sm text-muted-foreground">{t('No QUL verse links available.','لا توجد روابط آيات QUL لهذه المجموعة.')}</p>}
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t('Review history','سجل المراجعة')}</h3>
              {events.length ? <ol className="max-h-96 space-y-2 overflow-auto">{events.map(event => <li key={event.id} className="rounded-md border p-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><Badge variant="outline">{collectionStatusLabel(event.new_status,ar)}</Badge><time className="text-xs text-muted-foreground">{new Date(event.created_at).toLocaleString(locale)}</time></div><p className="mt-1">{event.reviewer_label}</p><p className="text-muted-foreground">{event.rationale}</p></li>)}</ol> : <p className="text-sm text-muted-foreground">{t('No review decisions recorded yet.','لا توجد قرارات مراجعة مسجلة بعد.')}</p>}
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button size="sm" disabled={busy} onClick={() => void decide([active.id],'approved')}>{t('Approve','اعتماد')}</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide([active.id],'published')}>{t('Publish','نشر')}</Button>
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => void decide([active.id],'rejected')}>{t('Reject','رفض')}</Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
