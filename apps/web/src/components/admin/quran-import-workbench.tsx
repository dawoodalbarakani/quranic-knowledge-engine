'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Database,
  FileJson2,
  RefreshCw,
  ShieldCheck,
  Upload
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import {
  EmptyState,
  LabeledField,
  PageHeader,
  StatStrip,
  StatusAlert
} from '@/components/shared';

export type ImportBatchSummary = {
  id: string;
  source_filename: string | null;
  source_sha256: string | null;
  importer_version: string | null;
  status: string;
  created_at: string | null;
  completed_at: string | null;
  report: {
    summary?: {
      verseRecords?: number;
      wordRecords?: number;
      distinctSurahs?: number;
      numericOnlyWordRecords?: number;
      markerContainingRecords?: number;
      nonContiguousVerses?: number;
      missingWordVerses?: number;
    };
    sourceFiles?: {
      verses?: { name?: string; sha256?: string };
      words?: { name?: string; sha256?: string };
    };
  } | null;
};

type ImportApiResult = {
  ok: boolean;
  dryRun: boolean;
  idempotentReplay: boolean;
  batchId: string | null;
  status: string;
  error?: string;
  sourceFiles: {
    verses: { name: string; sha256: string };
    words: { name: string; sha256: string };
    combinedSha256: string;
  };
  validation: {
    ok: boolean;
    summary: {
      verseRecords: number;
      wordRecords: number;
      distinctSurahs: number;
      numericOnlyWordRecords: number;
      markerContainingRecords: number;
      nonContiguousVerses: number;
      missingWordVerses: number;
    };
    errors: string[];
    warnings: string[];
  };
};

async function computeFileSha256(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function QuranImportWorkbench({
  locale,
  initialBatches,
  initialTotals
}: {
  locale: string;
  initialBatches: ImportBatchSummary[];
  initialTotals: { verses: number; words: number };
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);

  const [batches, setBatches] = useState<ImportBatchSummary[]>(initialBatches);
  const [totals, setTotals] = useState(initialTotals);
  const [sourceTitle, setSourceTitle] = useState('Supplied Uthmani JSON archives');
  const [versesFile, setVersesFile] = useState<File | null>(null);
  const [wordsFile, setWordsFile] = useState<File | null>(null);
  const [versesLocalSha, setVersesLocalSha] = useState('');
  const [wordsLocalSha, setWordsLocalSha] = useState('');
  const [expectedVersesSha, setExpectedVersesSha] = useState('');
  const [expectedWordsSha, setExpectedWordsSha] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<ImportApiResult | null>(null);

  async function refresh() {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/imports', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t('Could not refresh import history.', 'تعذر تحديث سجل الاستيراد.'));
      setBatches(data.batches ?? []);
      setTotals(data.totals ?? { verses: 0, words: 0 });
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t('Could not refresh import history.', 'تعذر تحديث سجل الاستيراد.'));
    } finally {
      setBusy(false);
    }
  }

  async function onSelectVerses(file: File | null) {
    setVersesFile(file);
    setVersesLocalSha('');
    setResult(null);
    setErrorMsg('');
    if (file) {
      try {
        setVersesLocalSha(await computeFileSha256(file));
      } catch {
        setVersesLocalSha('');
      }
    }
  }

  async function onSelectWords(file: File | null) {
    setWordsFile(file);
    setWordsLocalSha('');
    setResult(null);
    setErrorMsg('');
    if (file) {
      try {
        setWordsLocalSha(await computeFileSha256(file));
      } catch {
        setWordsLocalSha('');
      }
    }
  }

  async function submit(dryRun: boolean, e?: FormEvent) {
    e?.preventDefault();
    if (!versesFile || !wordsFile) {
      setErrorMsg(t('Please select both the verses JSON and words JSON files.', 'يرجى اختيار ملفي الآيات والكلمات بصيغة JSON.'));
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setResult(null);

    try {
      const form = new FormData();
      form.append('verses', versesFile);
      form.append('words', wordsFile);
      form.append('sourceTitle', sourceTitle.trim() || 'Supplied Uthmani JSON archives');
      if (expectedVersesSha.trim()) form.append('expectedVersesSha256', expectedVersesSha.trim());
      if (expectedWordsSha.trim()) form.append('expectedWordsSha256', expectedWordsSha.trim());
      form.append('dryRun', dryRun ? 'true' : 'false');

      const res = await fetch('/api/admin/imports', { method: 'POST', body: form });
      const data = (await res.json()) as ImportApiResult;
      if (data.sourceFiles && data.validation) {
        setResult(data);
      }
      if (!res.ok) {
        setErrorMsg(data.error ?? t('Validation or import failed.', 'فشل التحقق أو الاستيراد.'));
        return;
      }
      if (!dryRun) {
        await refresh();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Import request failed.', 'تعذر إرسال طلب الاستيراد.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={t('Administration · Data ingestion', 'الإدارة · استيراد البيانات')}
        title={t('Quran archive import', 'استيراد أرشيفات المصحف')}
        description={t(
          'Upload verified Uthmani verse and word JSON files. Checksums are computed before storage, and source text is never rewritten or inferred.',
          'ارفع ملفي الآيات والكلمات العثمانيين بصيغة JSON. تُحسب بصمة SHA-256 قبل الحفظ، ولا يُعدّل النص المصدري أو تُستنتج تحليلات صرفية.'
        )}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={busy}>
              <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />
              {t('Refresh', 'تحديث')}
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/${locale}/quran`}>{t('Open reader', 'فتح المصحف')}</Link>
            </Button>
          </>
        }
      />

      <StatStrip
        locale={locale}
        items={[
          { label: t('Indexed verses', 'الآيات المفهرسة'), value: totals.verses },
          { label: t('Indexed words', 'الكلمات المفهرسة'), value: totals.words },
          { label: t('Import batches', 'دفعات الاستيراد'), value: batches.length }
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <Card className="p-6">
          <form onSubmit={(e) => void submit(false, e)} className="space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">
                  {t('Upload Uthmani JSON pair', 'رفع زوج ملفات JSON العثمانية')}
                </h2>
                <span className="font-mono text-[11px] text-muted-foreground">UTF-8 · ≤ 25 MB</span>
              </div>
              <Separator />
            </div>

            <LabeledField htmlFor="import-title" label={t('Source edition label', 'تسمية الإصدار المصدري')}>
              <Input
                id="import-title"
                value={sourceTitle}
                onChange={(e) => setSourceTitle(e.target.value)}
                maxLength={200}
                required
              />
            </LabeledField>

            <div className="grid gap-4 md:grid-cols-2">
              <Card className="gap-2 bg-muted/40 p-4 shadow-none">
                <Label htmlFor="verses-file" className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <FileJson2 className="size-4 text-primary" />
                  {t('Verses JSON (surah:ayah)', 'ملف الآيات JSON')}
                </Label>
                <Input
                  id="verses-file"
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void onSelectVerses(e.target.files?.[0] ?? null)}
                  className="h-auto cursor-pointer py-1.5 text-xs file:me-3 file:text-xs file:font-medium"
                />
                {versesLocalSha && (
                  <p className="break-all font-mono text-[11px] leading-4 text-muted-foreground">
                    SHA-256: {versesLocalSha}
                  </p>
                )}
                <Input
                  type="text"
                  className="font-mono text-xs"
                  dir="ltr"
                  value={expectedVersesSha}
                  onChange={(e) => setExpectedVersesSha(e.target.value)}
                  placeholder={t('Expected SHA-256 (optional)', 'بصمة SHA-256 المتوقعة (اختياري)')}
                />
              </Card>

              <Card className="gap-2 bg-muted/40 p-4 shadow-none">
                <Label htmlFor="words-file" className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <FileJson2 className="size-4 text-primary" />
                  {t('Words JSON (surah:ayah:word)', 'ملف الكلمات JSON')}
                </Label>
                <Input
                  id="words-file"
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void onSelectWords(e.target.files?.[0] ?? null)}
                  className="h-auto cursor-pointer py-1.5 text-xs file:me-3 file:text-xs file:font-medium"
                />
                {wordsLocalSha && (
                  <p className="break-all font-mono text-[11px] leading-4 text-muted-foreground">
                    SHA-256: {wordsLocalSha}
                  </p>
                )}
                <Input
                  type="text"
                  className="font-mono text-xs"
                  dir="ltr"
                  value={expectedWordsSha}
                  onChange={(e) => setExpectedWordsSha(e.target.value)}
                  placeholder={t('Expected SHA-256 (optional)', 'بصمة SHA-256 المتوقعة (اختياري)')}
                />
              </Card>
            </div>

            {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}

            {result && (
              <StatusAlert
                tone={result.ok ? 'success' : 'error'}
                title={
                  result.idempotentReplay
                    ? t('Already imported (idempotent replay detected).', 'هذه الدفعة مستوردة مسبقاً (تم اكتشاف بصمة مطابقة).')
                    : result.dryRun && result.ok
                      ? t('Validation passed. No database writes were made.', 'نجح التحقق دون كتابة أي بيانات في قاعدة البيانات.')
                      : result.ok
                        ? t('Import committed and search index updated.', 'تم استيراد البيانات وتحديث فهرس البحث بنجاح.')
                        : t('Validation failed. Zero rows were written.', 'فشل التحقق. لم تُكتب أي صفوف في قاعدة البيانات.')
                }
              >
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-[11px] tabular-nums sm:grid-cols-3">
                  <div>
                    <dt className="font-sans text-muted-foreground">{t('Verses', 'الآيات')}</dt>
                    <dd className="text-foreground">{result.validation.summary.verseRecords.toLocaleString(ar ? 'ar' : 'en')}</dd>
                  </div>
                  <div>
                    <dt className="font-sans text-muted-foreground">{t('Words', 'الكلمات')}</dt>
                    <dd className="text-foreground">{result.validation.summary.wordRecords.toLocaleString(ar ? 'ar' : 'en')}</dd>
                  </div>
                  <div>
                    <dt className="font-sans text-muted-foreground">{t('Surahs', 'السور')}</dt>
                    <dd className="text-foreground">{result.validation.summary.distinctSurahs}</dd>
                  </div>
                </dl>
                {result.validation.warnings.length > 0 && (
                  <ul className="mt-2 list-inside list-disc space-y-0.5 text-[11px] text-muted-foreground">
                    {result.validation.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                )}
                {result.validation.errors.length > 0 && (
                  <ul className="mt-2 list-inside list-disc space-y-0.5 text-[11px]">
                    {result.validation.errors.slice(0, 8).map((err, i) => <li key={i}>{err}</li>)}
                  </ul>
                )}
              </StatusAlert>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button type="button" variant="outline" onClick={() => void submit(true)} disabled={busy || !versesFile || !wordsFile}>
                <ShieldCheck className="size-4" />
                {t('Validate only (dry run)', 'تحقق فقط (تجريبي)')}
              </Button>
              <Button type="submit" disabled={busy || !versesFile || !wordsFile}>
                {busy ? <Spinner className="size-4" /> : <Upload className="size-4" />}
                {busy
                  ? t('Processing…', 'جارٍ التنفيذ…')
                  : t('Verify & import to database', 'تحقق واستيراد إلى قاعدة البيانات')}
              </Button>
            </div>
          </form>
        </Card>

        <Card className="space-y-4 p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Database className="size-4 text-primary" />
            <span>{t('Preservation policy', 'سياسة حفظ الدليل')}</span>
          </div>
          <p className="text-sm leading-6 text-muted-foreground">
            {t(
              'Original Uthmani text, numeric-only markers, and Quranic stop/hizb signs (۞) are preserved verbatim. Search normalization is written only to the derived index columns.',
              'يُحفظ النص العثماني الأصلي والرموز الرقمية وعلامات الحزب (۞) حرفياً دون حذف أو تعديل. يُحفظ التطبيع فقط في حقول البحث المشتقة.'
            )}
          </p>
          <Separator />
          <dl className="divide-y divide-border text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">{t('Source records preserved', 'حفظ السجلات الأصلية')}</dt>
              <dd className="font-medium text-foreground">{t('Required', 'إلزامي')}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">{t('Text rewriting', 'إعادة كتابة النص')}</dt>
              <dd className="font-medium text-foreground">{t('Disabled', 'معطّل')}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">{t('Morphology inference', 'استنتاج الصرف والجذور')}</dt>
              <dd className="font-medium text-foreground">{t('Disabled', 'معطّل')}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">{t('Idempotent replay protection', 'منع تكرار الدفعات')}</dt>
              <dd className="font-mono text-[11px] text-foreground">SHA-256</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-sm font-semibold text-foreground">{t('Import history', 'سجل دفعات الاستيراد')}</h2>
          <Badge variant="outline" className="font-mono text-xs tabular-nums">{batches.length}</Badge>
        </div>
        {batches.length === 0 ? (
          <EmptyState
            icon={<Database className="size-5 text-muted-foreground" />}
            title={t('No Quran archives have been imported yet.', 'لم تُستورد أي أرشيفات قرآنية بعد.')}
          />
        ) : (
          <Table className="min-w-[680px] text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="px-5">{t('Files', 'الملفات')}</TableHead>
                <TableHead className="px-4">{t('Status', 'الحالة')}</TableHead>
                <TableHead className="px-4">{t('Counts', 'الأعداد')}</TableHead>
                <TableHead className="px-4">SHA-256</TableHead>
                <TableHead className="px-5">{t('Completed', 'تاريخ الإكمال')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {batches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="px-5 py-3 font-medium text-foreground">{b.source_filename ?? b.id.slice(0, 8)}</TableCell>
                  <TableCell className="px-4 py-3">
                    <Badge variant={b.status === 'imported' ? 'default' : 'outline'}>
                      {b.status === 'imported' ? t('Imported', 'مكتمل') : b.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-4 py-3 font-mono tabular-nums text-muted-foreground">
                    {(b.report?.summary?.verseRecords ?? 0).toLocaleString(ar ? 'ar' : 'en')} /{' '}
                    {(b.report?.summary?.wordRecords ?? 0).toLocaleString(ar ? 'ar' : 'en')}
                  </TableCell>
                  <TableCell className="px-4 py-3 font-mono text-[11px] text-muted-foreground" dir="ltr">
                    {b.source_sha256 ? `${b.source_sha256.slice(0, 12)}…` : '—'}
                  </TableCell>
                  <TableCell className="px-5 py-3 font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                    {b.completed_at ? b.completed_at.slice(0, 19).replace('T', ' ') : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
