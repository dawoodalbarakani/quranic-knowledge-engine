'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Activity,
  BookOpenText,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock3,
  FileText,
  LogOut,
  MessageSquareText,
  Scale,
  ShieldCheck,
  X
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from '@/components/ui/collapsible';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState, LabeledField, PageHeader, StatusAlert } from '@/components/shared';
import { safeHttpsHref } from '@/lib/safe-url';
import { formatDateTimeUtc } from '@/lib/format';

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
    await fetch('/api/reviewer/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'qke-web' }
    });
    window.location.assign(`/${locale}/review/morphology/login`);
  }

  const label = (key: string) => ({
    unreviewed: ar ? 'بانتظار المراجعة' : 'Unreviewed',
    suggested: ar ? 'مقترح' : 'Suggested',
    reviewed: ar ? 'معتمد' : 'Reviewed',
    rejected: ar ? 'مرفوض' : 'Rejected'
  })[key] ?? key;

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        icon={<ShieldCheck className="size-4 text-primary" />}
        eyebrow={ar ? 'مساحة المراجعة العلمية' : 'Scholarly review workspace'}
        title={ar ? 'مراجعة التحليلات الصرفية' : 'Morphology review'}
        description={ar ? 'افحص التحليلات المتعددة للكلمة، وراجع الإسناد والمصادر قبل اتخاذ قرار موثق.' : 'Inspect multiple analyses for each word and verify provenance before recording a review decision.'}
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/${locale}/admin/morphology/licenses`}>
                <Scale className="size-4" />
                {ar ? 'تراخيص المصادر' : 'Source licenses'}
              </Link>
            </Button>
            <Button variant="outline" size="sm" onClick={logout}>
              <LogOut className="size-4" />
              {ar ? 'تسجيل الخروج' : 'Sign out'}
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" aria-label={ar ? 'حالة المراجعة' : 'Review status'}>
          {STATUSES.map((item) => (
            <Button
              key={item}
              type="button"
              size="sm"
              variant={status === item ? 'default' : 'outline'}
              aria-pressed={status === item}
              onClick={() => { setStatus(item); void loadQueue(item); }}
              className="text-xs"
            >
              {label(item)}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {loading ? (ar ? 'جارٍ التحميل…' : 'Loading…') : (ar ? `${analyses.length} تحليل في هذه الصفحة` : `${analyses.length} analyses on this page`)}
        </p>
      </div>

      {message && <StatusAlert tone="info">{message}</StatusAlert>}

      <div className="grid gap-5 lg:grid-cols-[minmax(270px,.82fr)_minmax(0,1.18fr)]">
        <section aria-label={ar ? 'قائمة التحليلات' : 'Analysis queue'} className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{ar ? 'قائمة التحليلات' : 'Analysis queue'}</h2>
            <span className="text-xs text-muted-foreground">{label(status)}</span>
          </div>
          {analyses.length === 0 ? (
            <Card className="p-0">
              <EmptyState
                icon={<BookOpenText className="size-5 text-muted-foreground" />}
                title={ar ? 'لا توجد تحليلات هنا' : 'Nothing in this queue'}
                description={ar ? 'ستظهر التحليلات عند توفر سجلات صرفية ذات مصدر موثق.' : 'Analyses will appear when sourced morphology records are available.'}
              />
            </Card>
          ) : (
            <div className="space-y-2">
              {analyses.map((item) => (
                <Card
                  key={item.analysis_id}
                  className={`p-0 transition-colors ${selectedId === item.analysis_id ? 'border-primary bg-accent/40' : 'hover:bg-muted/50'}`}
                >
                  <button
                    type="button"
                    onClick={() => { setSelectedId(item.analysis_id); setRationale(''); setEvents([]); setEventsOpen(false); }}
                    aria-pressed={selectedId === item.analysis_id}
                    className="w-full p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">{item.surah_number}:{item.ayah_number} · {item.word_position}</span>
                      <Badge variant="outline" className="text-[10px]">{label(item.review_status)}</Badge>
                    </div>
                    <p dir="rtl" className="quran-text mt-3 text-2xl">{item.word_text}</p>
                    <p className="mt-2 text-xs text-muted-foreground">{item.lemma_text ?? (ar ? 'دون لِمّة مسجلة' : 'No lemma recorded')} {item.root_text ? `· ${item.root_text}` : ''}</p>
                    <p className="mt-2 truncate text-[11px] text-muted-foreground">{item.source_title ?? item.dataset_key ?? (ar ? 'لا يوجد مصدر مرتبط' : 'No linked source')}</p>
                  </button>
                </Card>
              ))}
            </div>
          )}
        </section>

        <section aria-label={ar ? 'تفاصيل التحليل' : 'Analysis details'} className="min-w-0">
          {!selected ? (
            <Card className="p-0">
              <EmptyState
                icon={<FileText className="size-5 text-muted-foreground" />}
                description={ar ? 'اختر تحليلاً لعرض تفاصيله ومصادره.' : 'Select an analysis to inspect its details and sources.'}
              />
            </Card>
          ) : (
            <Card className="gap-0 overflow-hidden p-0">
              <div className="p-5 md:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold tracking-[.12em] text-muted-foreground">{ar ? 'تفاصيل التحليل' : 'ANALYSIS DETAILS'}</span>
                  <Badge variant={selected.review_status === 'reviewed' ? 'default' : 'outline'}>{label(selected.review_status)}</Badge>
                </div>
                <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-xs text-muted-foreground">{ar ? 'موضع الكلمة' : 'Word occurrence'}</p>
                    <p className="quran-text mt-1 text-3xl" dir="rtl">{selected.word_text}</p>
                    <p className="mt-2 text-xs text-muted-foreground">{ar ? `السورة ${selected.surah_number} · الآية ${selected.ayah_number} · الكلمة ${selected.word_position}` : `Surah ${selected.surah_number} · Ayah ${selected.ayah_number} · Word ${selected.word_position}`}</p>
                  </div>
                  {selected.confidence !== null && (
                    <div className="text-end">
                      <p className="text-xs text-muted-foreground">{ar ? 'درجة المصدر' : 'Source confidence'}</p>
                      <p className="mt-1 font-mono text-lg tabular-nums">{Number(selected.confidence).toFixed(2)}</p>
                    </div>
                  )}
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <Card className="bg-muted/60 p-3 shadow-none">
                    <p className="text-[11px] text-muted-foreground">{ar ? 'نوع الكلمة' : 'Part of speech'}</p>
                    <p className="mt-1 text-sm font-medium">{selected.part_of_speech ?? '—'}</p>
                  </Card>
                  <Card className="bg-muted/60 p-3 shadow-none">
                    <p className="text-[11px] text-muted-foreground">{ar ? 'اللِمّة والجذر' : 'Lemma and root'}</p>
                    <p className="mt-1 text-sm font-medium">{selected.lemma_text ?? '—'}{selected.root_text ? ` · ${selected.root_text}` : ''}</p>
                  </Card>
                </div>
              </div>
              <Separator />
              <div className="space-y-5 p-5 md:p-6">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <FileText className="size-4 text-muted-foreground" />
                    {ar ? 'الإسناد والمصدر' : 'Provenance and source'}
                  </h3>
                  <Card className="mt-3 p-4 shadow-none">
                    <p className="text-sm font-medium">{selected.source_title ?? selected.dataset_key ?? (ar ? 'لا يوجد مصدر مرتبط' : 'No linked source')}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[selected.dataset_version, selected.license_status ? (ar ? `حالة الترخيص: ${({ pending: 'قيد المراجعة', approved: 'معتمد', restricted: 'مقيّد', rejected: 'مرفوض' }[selected.license_status] ?? selected.license_status)}` : `License: ${selected.license_status}`) : null].filter(Boolean).join(' · ') || (ar ? 'بيانات مجموعة المصدر غير متاحة' : 'Dataset metadata unavailable')}
                    </p>
                    {selected.citations?.length ? (
                      <ul className="mt-4 space-y-3">
                        {selected.citations.map((citation) => {
                          const safeUrl = safeHttpsHref(citation.url);
                          return (
                            <li key={citation.sourceReferenceId} className="border-t border-border pt-3 text-sm">
                              <p className="font-medium">{citation.title}</p>
                              <p className="mt-1 text-xs text-muted-foreground">{[citation.chapter, citation.section, citation.locator].filter(Boolean).join(' · ') || citation.supportType}</p>
                              {safeUrl && <a href={safeUrl} target="_blank" rel="noreferrer noopener" className="mt-1 inline-block text-xs text-primary underline underline-offset-4">{ar ? 'فتح المصدر' : 'Open source'}</a>}
                              {citation.note && <p className="mt-2 text-xs leading-6 text-muted-foreground">{citation.note}</p>}
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="mt-3 text-xs text-muted-foreground">{ar ? 'لا توجد إحالات مصدرية مرتبطة بهذا التحليل.' : 'No source citations are linked to this analysis.'}</p>
                    )}
                  </Card>
                </div>

                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Activity className="size-4 text-muted-foreground" />
                    {ar ? 'خصائص التحليل' : 'Analysis features'}
                  </h3>
                  <ScrollArea className="mt-3 max-h-48 rounded-[var(--radius)] border border-border bg-muted/60">
                    <pre dir="ltr" className="p-4 text-xs leading-6">{JSON.stringify(selected.features ?? {}, null, 2)}</pre>
                  </ScrollArea>
                </div>

                <Collapsible open={eventsOpen} onOpenChange={setEventsOpen}>
                  <CollapsibleTrigger asChild>
                    <Button type="button" variant="outline" className="w-full justify-between">
                      <span className="flex items-center gap-2">
                        <Clock3 className="size-4 text-muted-foreground" />
                        {ar ? 'سجل المراجعة' : 'Review history'}
                      </span>
                      {eventsOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="mt-3">
                    <Card className="divide-y divide-border bg-muted/40 p-0 shadow-none">
                      {events.length ? events.map((event) => (
                        <div key={event.id} className="p-3 text-xs">
                          <p className="font-medium text-foreground">{event.previous_status ? `${label(event.previous_status)} → ` : ''}{label(event.new_status)} · {event.reviewer_label}</p>
                          <p className="mt-1 text-muted-foreground">{event.rationale}</p>
                          <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">{formatDateTimeUtc(event.created_at)}</p>
                        </div>
                      )) : (
                        <p className="p-3 text-xs text-muted-foreground">{ar ? 'لا توجد قرارات مسجلة.' : 'No recorded decisions.'}</p>
                      )}
                    </Card>
                  </CollapsibleContent>
                </Collapsible>

                {canDecide && (status === 'unreviewed' || status === 'suggested') && (
                  <div className="space-y-3 border-t border-border pt-5">
                    <LabeledField
                      htmlFor="review-rationale"
                      label={
                        <span className="flex items-center gap-2">
                          <MessageSquareText className="size-4 text-muted-foreground" />
                          {ar ? 'تعليل القرار' : 'Decision rationale'}
                          <span className="text-xs font-normal text-muted-foreground">{ar ? '(10 أحرف على الأقل)' : '(at least 10 characters)'}</span>
                        </span>
                      }
                      hint={<span className="font-mono tabular-nums">{rationale.trim().length} / 10+</span>}
                    >
                      <Textarea
                        id="review-rationale"
                        rows={4}
                        minLength={10}
                        maxLength={4000}
                        value={rationale}
                        onChange={(event) => setRationale(event.target.value)}
                        placeholder={ar ? 'اذكر سبب اعتماد التحليل أو رفضه، مع الإشارة إلى الدليل…' : 'Explain the evidence supporting approval or rejection…'}
                      />
                    </LabeledField>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => void submitDecision('reviewed')} disabled={!!decision || rationale.trim().length < 10} className="flex-1 sm:flex-none">
                        <CheckCheck className="size-4" />
                        {decision === 'reviewed' ? (ar ? 'جارٍ الاعتماد…' : 'Approving…') : (ar ? 'اعتماد التحليل' : 'Approve analysis')}
                      </Button>
                      <Button variant="outline" onClick={() => void submitDecision('rejected')} disabled={!!decision || rationale.trim().length < 10}>
                        <X className="size-4" />
                        {decision === 'rejected' ? (ar ? 'جارٍ الرفض…' : 'Rejecting…') : (ar ? 'رفض التحليل' : 'Reject analysis')}
                      </Button>
                    </div>
                    <p className="text-[11px] leading-5 text-muted-foreground">{ar ? 'الاعتماد مشروط بوجود دعوى مصدر معتمدة وإحالات موثقة وترخيص مجموعة بيانات مقبول.' : 'Approval requires an approved source claim, source citations, and an approved dataset license.'}</p>
                  </div>
                )}
                {!canDecide && (status === 'unreviewed' || status === 'suggested') && (
                  <p className="border-t border-border pt-4 text-xs leading-6 text-muted-foreground">{ar ? 'حسابك يملك صلاحية الاطلاع فقط. يلزم دور المراجع الأول أو مسؤول النظام لتسجيل القرارات.' : 'Your account has read-only access. A senior reviewer or administrator role is required to record decisions.'}</p>
                )}
              </div>
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
