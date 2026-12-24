'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, AlertCircle, BookOpenText, CheckCheck, ChevronDown, ChevronUp, Clock3, FileText, LogOut, MessageSquareText, ShieldCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export type ReviewAnalysis = {
  analysis_id: string; word_occurrence_id: string; canonical_occurrence_key: string | null;
  word_text: string; word_position: number; surah_number: number; ayah_number: number;
  part_of_speech: string | null; features: Record<string, unknown> | null;
  review_status: string; source_claim_id: string | null; source_dataset_id: string | null;
  source_record_key: string | null; source_analysis_key: string | null; source_version: string | null;
  confidence: number | string | null; analysis_payload_sha256: string | null;
  lemma_text: string | null; root_text: string | null; dataset_key: string | null;
  dataset_version: string | null; license_status: string | null; source_title: string | null;
  citations: Array<{ sourceReferenceId: string; title: string; url: string | null; locator: string | null; chapter: string | null; section: string | null; supportType: string; note: string | null }>;
};
type ReviewEvent = { id: string; previous_status: string | null; new_status: string; reviewer_user_id: string | null; reviewer_label: string; rationale: string; created_at: string };

const STATUSES = ['unreviewed', 'suggested', 'reviewed', 'rejected'] as const;

export function MorphologyWorkbench({ locale, initialAnalyses, canDecide }: { locale: string; initialAnalyses: ReviewAnalysis[]; canDecide: boolean }) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('unreviewed');
  const [analyses, setAnalyses] = useState(initialAnalyses);
  const [selectedId, setSelectedId] = useState(initialAnalyses[0]?.analysis_id ?? '');
  const [rationale, setRationale] = useState('');
  const [events, setEvents] = useState<ReviewEvent[]>([]);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [decision, setDecision] = useState<'reviewed' | 'rejected' | null>(null);
  const [message, setMessage] = useState('');
  const selected = analyses.find((item) => item.analysis_id === selectedId) ?? null;

  async function loadQueue(nextStatus: (typeof STATUSES)[number]) {
    setLoading(true);
    setMessage('');
    try {
      const response = await fetch(`/api/reviewer/queue?status=${nextStatus}&limit=50&offset=0`, { cache: 'no-store' });
      if (response.status === 401) { router.replace(`/${locale}/review/morphology/login`); return; }
      const data = await response.json() as { analyses?: ReviewAnalysis[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Queue unavailable');
      const rows = data.analyses ?? [];
      setAnalyses(rows);
      setSelectedId(rows[0]?.analysis_id ?? '');
      setEvents([]);
      setEventsOpen(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ar ? 'تعذر تحميل القائمة.' : 'Could not load the queue.'));
    } finally { setLoading(false); }
  }

  useEffect(() => {
    if (!selectedId || !eventsOpen) return;
    let active = true;
    void fetch(`/api/reviewer/analyses/${selectedId}/events`, { cache: 'no-store' })
      .then(async (response) => response.ok ? await response.json() as { events: ReviewEvent[] } : { events: [] })
      .then((data) => { if (active) setEvents(data.events ?? []); })
      .catch(() => { if (active) setEvents([]); });
    return () => { active = false; };
  }, [selectedId, eventsOpen]);

  async function submitDecision(nextDecision: 'reviewed' | 'rejected') {
    if (!selected || rationale.trim().length < 10 || decision) return;
    setDecision(nextDecision);
    setMessage('');
    try {
      const response = await fetch(`/api/reviewer/analyses/${selected.analysis_id}/decision`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: nextDecision, rationale: rationale.trim() })
      });
      const data = await response.json() as { error?: string; message?: string };
      if (response.status === 401) { router.replace(`/${locale}/review/morphology/login`); return; }
      if (!response.ok) throw new Error(data.message ?? data.error ?? (ar ? 'تعذر حفظ القرار.' : 'Could not save the decision.'));
      const successMessage = nextDecision === 'reviewed' ? (ar ? 'تم اعتماد التحليل وتسجيل القرار.' : 'Analysis approved and decision recorded.') : (ar ? 'تم رفض التحليل وتسجيل القرار.' : 'Analysis rejected and decision recorded.');
      setRationale('');
      await loadQueue(status);
      setMessage(successMessage);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (ar ? 'تعذر حفظ القرار.' : 'Could not save the decision.'));
    } finally { setDecision(null); }
  }

  async function logout() {
    await fetch('/api/reviewer/logout', { method: 'POST' });
    router.replace(`/${locale}/review/morphology/login`);
    router.refresh();
  }

  const label = (key: string) => ({
    unreviewed: ar ? 'بانتظار المراجعة' : 'Unreviewed',
    suggested: ar ? 'مقترح' : 'Suggested',
    reviewed: ar ? 'معتمد' : 'Reviewed',
    rejected: ar ? 'مرفوض' : 'Rejected'
  })[key] ?? key;

  return <div className="container-shell py-8 md:py-12">
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-7">
      <div>
        <div className="flex items-center gap-2 text-xs font-semibold tracking-[.14em] text-muted-foreground"><ShieldCheck className="size-4" />{ar ? 'مساحة المراجعة العلمية' : 'SCHOLARLY REVIEW WORKSPACE'}</div>
        <h1 className="mt-3 font-serif text-3xl font-semibold md:text-4xl">{ar ? 'مراجعة التحليلات الصرفية' : 'Morphology review'}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">{ar ? 'افحص التحليلات المتعددة للكلمة، وراجع الإسناد والمصادر قبل اتخاذ قرار موثق.' : 'Inspect multiple analyses for each word and verify provenance before recording a review decision.'}</p>
      </div>
      <Button variant="outline" size="sm" onClick={logout}><LogOut className="size-4" />{ar ? 'تسجيل الخروج' : 'Sign out'}</Button>
    </div>

    <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2" aria-label={ar ? 'حالة المراجعة' : 'Review status'}>
        {STATUSES.map((item) => <button key={item} type="button" aria-pressed={status === item} onClick={() => { setStatus(item); void loadQueue(item); }}
          className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${status === item ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted'}`}>{label(item)}</button>)}
      </div>
      <p className="text-xs text-muted-foreground">{loading ? (ar ? 'جارٍ التحميل…' : 'Loading…') : (ar ? `${analyses.length} تحليل في هذه الصفحة` : `${analyses.length} analyses on this page`)}</p>
    </div>

    {message && <div role="status" className="mt-5 flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm"><AlertCircle className="mt-0.5 size-4 shrink-0 text-primary" /><span>{message}</span></div>}

    <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(270px,.82fr)_minmax(0,1.18fr)]">
      <section aria-label={ar ? 'قائمة التحليلات' : 'Analysis queue'}>
        <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">{ar ? 'قائمة التحليلات' : 'Analysis queue'}</h2><span className="text-xs text-muted-foreground">{label(status)}</span></div>
        {analyses.length === 0 ? <Card className="p-7 text-center"><BookOpenText className="mx-auto size-7 text-muted-foreground" /><h3 className="mt-3 font-semibold">{ar ? 'لا توجد تحليلات هنا' : 'Nothing in this queue'}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{ar ? 'ستظهر التحليلات عند توفر سجلات صرفية ذات مصدر موثق.' : 'Analyses will appear when sourced morphology records are available.'}</p></Card> :
          <div className="space-y-2">
            {analyses.map((item) => <button key={item.analysis_id} type="button" onClick={() => { setSelectedId(item.analysis_id); setRationale(''); setEvents([]); setEventsOpen(false); }}
              aria-pressed={selectedId === item.analysis_id}
              className={`w-full rounded-xl border p-4 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selectedId === item.analysis_id ? 'border-primary bg-secondary/70' : 'border-border bg-card hover:bg-muted/60'}`}>
              <div className="flex items-center justify-between gap-2"><span className="text-xs text-muted-foreground">{item.surah_number}:{item.ayah_number} · {item.word_position}</span><span className="rounded-md bg-muted px-2 py-1 text-[10px]">{label(item.review_status)}</span></div>
              <p dir="rtl" className="quran-text mt-3 text-2xl">{item.word_text}</p>
              <p className="mt-2 text-xs text-muted-foreground">{item.lemma_text ?? (ar ? 'دون لِمّة مسجلة' : 'No lemma recorded')} {item.root_text ? `· ${item.root_text}` : ''}</p>
              <p className="mt-2 truncate text-[11px] text-muted-foreground">{item.source_title ?? item.dataset_key ?? (ar ? 'لا يوجد مصدر مرتبط' : 'No linked source')}</p>
            </button>)}
          </div>}
      </section>

      <section aria-label={ar ? 'تفاصيل التحليل' : 'Analysis details'} className="min-w-0">
        {!selected ? <Card className="grid min-h-64 place-items-center p-8 text-center"><div><FileText className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 text-sm text-muted-foreground">{ar ? 'اختر تحليلاً لعرض تفاصيله ومصادره.' : 'Select an analysis to inspect its details and sources.'}</p></div></Card> :
          <Card className="overflow-hidden">
            <div className="border-b border-border p-5 md:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs font-semibold tracking-[.12em] text-muted-foreground">{ar ? 'تفاصيل التحليل' : 'ANALYSIS DETAILS'}</span><span className="rounded-md bg-muted px-2.5 py-1 text-xs">{label(selected.review_status)}</span></div>
              <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
                <div><p className="text-xs text-muted-foreground">{ar ? 'موضع الكلمة' : 'Word occurrence'}</p><p className="quran-text mt-1 text-3xl" dir="rtl">{selected.word_text}</p><p className="mt-2 text-xs text-muted-foreground">{ar ? `السورة ${selected.surah_number} · الآية ${selected.ayah_number} · الكلمة ${selected.word_position}` : `Surah ${selected.surah_number} · Ayah ${selected.ayah_number} · Word ${selected.word_position}`}</p></div>
                {selected.confidence !== null && <div className="text-end"><p className="text-xs text-muted-foreground">{ar ? 'درجة المصدر' : 'Source confidence'}</p><p className="mt-1 font-mono text-lg">{Number(selected.confidence).toFixed(2)}</p></div>}
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-muted/60 p-3"><p className="text-[11px] text-muted-foreground">{ar ? 'نوع الكلمة' : 'Part of speech'}</p><p className="mt-1 text-sm font-medium">{selected.part_of_speech ?? '—'}</p></div>
                <div className="rounded-lg bg-muted/60 p-3"><p className="text-[11px] text-muted-foreground">{ar ? 'اللِمّة والجذر' : 'Lemma and root'}</p><p className="mt-1 text-sm font-medium">{selected.lemma_text ?? '—'}{selected.root_text ? ` · ${selected.root_text}` : ''}</p></div>
              </div>
            </div>
            <div className="space-y-5 p-5 md:p-6">
              <div><h3 className="flex items-center gap-2 text-sm font-semibold"><FileText className="size-4 text-muted-foreground" />{ar ? 'الإسناد والمصدر' : 'Provenance and source'}</h3>
                <div className="mt-3 rounded-xl border border-border p-4">
                  <p className="text-sm font-medium">{selected.source_title ?? selected.dataset_key ?? (ar ? 'لا يوجد مصدر مرتبط' : 'No linked source')}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{[selected.dataset_version, selected.license_status ? `License: ${selected.license_status}` : null].filter(Boolean).join(' · ') || (ar ? 'بيانات مجموعة المصدر غير متاحة' : 'Dataset metadata unavailable')}</p>
                  {selected.citations?.length ? <ul className="mt-4 space-y-3">{selected.citations.map((citation) => <li key={citation.sourceReferenceId} className="border-t border-border pt-3 text-sm">
                    <p className="font-medium">{citation.title}</p><p className="mt-1 text-xs text-muted-foreground">{[citation.chapter, citation.section, citation.locator].filter(Boolean).join(' · ') || citation.supportType}</p>
                    {citation.url && <a href={citation.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-primary underline underline-offset-4">{ar ? 'فتح المصدر' : 'Open source'}</a>}
                    {citation.note && <p className="mt-2 text-xs leading-6 text-muted-foreground">{citation.note}</p>}
                  </li>)}</ul> : <p className="mt-3 text-xs text-muted-foreground">{ar ? 'لا توجد إحالات مصدرية مرتبطة بهذا التحليل.' : 'No source citations are linked to this analysis.'}</p>}
                </div>
              </div>
              <div><h3 className="flex items-center gap-2 text-sm font-semibold"><Activity className="size-4 text-muted-foreground" />{ar ? 'خصائص التحليل' : 'Analysis features'}</h3><pre dir="ltr" className="mt-3 max-h-48 overflow-auto rounded-xl bg-muted/60 p-4 text-xs leading-6">{JSON.stringify(selected.features ?? {}, null, 2)}</pre></div>
              <div>
                <button type="button" onClick={() => setEventsOpen((open) => !open)} className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-center gap-2"><Clock3 className="size-4 text-muted-foreground" />{ar ? 'سجل المراجعة' : 'Review history'}</span>{eventsOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                </button>
                {eventsOpen && <div className="mt-3 space-y-3">{events.length ? events.map((event) => <div key={event.id} className="border-s-2 border-border ps-4 text-xs"><p className="font-medium">{label(event.new_status)} · {event.reviewer_label}</p><p className="mt-1 text-muted-foreground">{event.rationale}</p><p className="mt-1 text-muted-foreground">{new Date(event.created_at).toLocaleString(locale)}</p></div>) : <p className="text-xs text-muted-foreground">{ar ? 'لا توجد قرارات مسجلة.' : 'No recorded decisions.'}</p>}</div>}
              </div>
              {canDecide && (status === 'unreviewed' || status === 'suggested') && <div className="border-t border-border pt-5">
                <label htmlFor="review-rationale" className="flex items-center gap-2 text-sm font-semibold"><MessageSquareText className="size-4 text-muted-foreground" />{ar ? 'تعليل القرار' : 'Decision rationale'} <span className="text-xs font-normal text-muted-foreground">{ar ? '(10 أحرف على الأقل)' : '(at least 10 characters)'}</span></label>
                <textarea id="review-rationale" rows={4} minLength={10} maxLength={4000} value={rationale} onChange={(event) => setRationale(event.target.value)}
                  placeholder={ar ? 'اذكر سبب اعتماد التحليل أو رفضه، مع الإشارة إلى الدليل…' : 'Explain the evidence supporting approval or rejection…'}
                  className="mt-3 w-full resize-y rounded-xl border border-input bg-background p-3 text-sm leading-7 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button onClick={() => void submitDecision('reviewed')} disabled={!!decision || rationale.trim().length < 10} className="flex-1 sm:flex-none"><CheckCheck className="size-4" />{decision === 'reviewed' ? (ar ? 'جارٍ الاعتماد…' : 'Approving…') : (ar ? 'اعتماد التحليل' : 'Approve analysis')}</Button>
                  <Button variant="outline" onClick={() => void submitDecision('rejected')} disabled={!!decision || rationale.trim().length < 10}><X className="size-4" />{decision === 'rejected' ? (ar ? 'جارٍ الرفض…' : 'Rejecting…') : (ar ? 'رفض التحليل' : 'Reject analysis')}</Button>
                </div>
                <p className="mt-3 text-[11px] leading-5 text-muted-foreground">{ar ? 'الاعتماد مشروط بوجود دعوى مصدر معتمدة وإحالات موثقة وترخيص مجموعة بيانات مقبول.' : 'Approval requires an approved source claim, source citations, and an approved dataset license.'}</p>
              </div>}
              {!canDecide && (status === 'unreviewed' || status === 'suggested') && <p className="border-t border-border pt-4 text-xs leading-6 text-muted-foreground">{ar ? 'حسابك يملك صلاحية الاطلاع فقط. يلزم دور المراجع الأول أو مسؤول النظام لتسجيل القرارات.' : 'Your account has read-only access. A senior reviewer or administrator role is required to record decisions.'}</p>}
            </div>
          </Card>}
      </section>
    </div>
  </div>;
}
