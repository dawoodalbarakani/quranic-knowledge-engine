"use client";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Plus,
  RefreshCw,
  Scale
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyState,
  LabeledField,
  PageHeader,
  StatusAlert
} from "@/components/shared";
import { safeHttpsHref } from "@/lib/safe-url";
import { formatDateTimeUtc } from "@/lib/format";

export type LicenseDataset = {
  id: string;
  source_title: string;
  dataset_key: string;
  dataset_version: string;
  license_status: "pending" | "approved" | "restricted" | "rejected";
  commercial_use_allowed: boolean | null;
  redistribution_allowed: boolean | null;
  license_reviewed_at: string | null;
  license_reviewed_by: string | null;
  license_review_rationale: string | null;
  terms_url: string | null;
  terms_snapshot: string | null;
  file_sha256: string | null;
};

type Event = {
  id: string;
  previous_status: string | null;
  new_status: string;
  commercial_use_allowed: boolean | null;
  redistribution_allowed: boolean | null;
  terms_url: string;
  terms_snapshot: string;
  reviewer_label: string;
  rationale: string;
  created_at: string;
};

const FILTER_OPTIONS = ["all", "pending", "approved", "restricted", "rejected"] as const;

export function LicenseWorkbench({ locale, initialDatasets }: { locale: string; initialDatasets: LicenseDataset[] }) {
  const ar = locale === "ar";
  const t = (en: string, aa: string) => (ar ? aa : en);
  const [items, setItems] = useState(initialDatasets);
  const [filter, setFilter] = useState<(typeof FILTER_OPTIONS)[number]>("all");
  const [current, setCurrent] = useState<LicenseDataset | null>(initialDatasets[0] ?? null);
  const [events, setEvents] = useState<Event[]>([]);
  const [decision, setDecision] = useState<"approved" | "restricted" | "rejected">(
    initialDatasets[0]?.license_status === "pending" || !initialDatasets[0] ? "restricted" : initialDatasets[0].license_status
  );
  const [commercial, setCommercial] = useState(initialDatasets[0]?.commercial_use_allowed === true);
  const [redistribution, setRedistribution] = useState(initialDatasets[0]?.redistribution_allowed === true);
  const [url, setUrl] = useState(initialDatasets[0]?.terms_url ?? "");
  const [snapshot, setSnapshot] = useState(initialDatasets[0]?.terms_snapshot ?? "");
  const [rationale, setRationale] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [history, setHistory] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newVersion, setNewVersion] = useState("1.0.0");
  const [newUrl, setNewUrl] = useState("");
  const [newSha, setNewSha] = useState("");

  const filteredItems = useMemo(
    () => (filter === "all" ? items : items.filter((d) => d.license_status === filter)),
    [filter, items]
  );

  const validationError = useMemo(() => {
    if (!current) return "";
    if (!safeHttpsHref(url)) return t("Official terms URL must start with https://", "يجب أن يبدأ رابط الشروط الرسمي بـ https://");
    if (snapshot.trim().length < 20) return t("Terms evidence snapshot must be at least 20 characters.", "يجب أن تحتوي نسخة نص الشروط على 20 حرفاً على الأقل.");
    if (rationale.trim().length < 10) return t("Decision rationale must be at least 10 characters.", "يجب أن تحتوي مبررات القرار على 10 أحرف على الأقل.");
    if (decision === "approved" && (!commercial || !redistribution)) {
      return t("Both rights must be explicitly granted for approval.", "يجب منح الحقين صراحةً للاعتماد.");
    }
    return "";
  }, [current, url, snapshot, rationale, decision, commercial, redistribution, ar]);

  const load = useCallback(async (d: LicenseDataset) => {
    const r = await fetch("/api/admin/morphology/licenses/" + encodeURIComponent(d.id) + "/events", { cache: "no-store" });
    const j = await r.json();
    if (!r.ok) throw Error(j.message ?? j.error ?? t("History unavailable", "السجل غير متاح"));
    setEvents(j.events ?? []);
  }, [ar]);

  async function select(d: LicenseDataset) {
    setCurrent(d);
    setMessage("");
    setErrorMsg("");
    setCommercial(d.commercial_use_allowed === true);
    setRedistribution(d.redistribution_allowed === true);
    setUrl(d.terms_url ?? "");
    setSnapshot(d.terms_snapshot ?? "");
    setRationale("");
    setDecision(d.license_status==="pending"?"restricted":d.license_status);
    setHistory(false);
    try {
      await load(d);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("History unavailable", "السجل غير متاح"));
    }
  }

  async function refreshAll() {
    setBusy(true);
    setMessage("");
    setErrorMsg("");
    try {
      const r = await fetch("/api/admin/morphology/licenses", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw Error(j.message ?? j.error ?? t("Datasets unavailable", "مجموعات البيانات غير متاحة"));
      const next: LicenseDataset[] = j.datasets ?? [];
      setItems(next);
      const selected = next.find((x) => x.id === current?.id) ?? next[0] ?? null;
      if (selected) await select(selected);
      else {
        setCurrent(null);
        setEvents([]);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("Refresh failed", "فشل التحديث"));
    } finally {
      setBusy(false);
    }
  }

  async function registerCandidate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setErrorMsg("");
    try {
      const r = await fetch("/api/admin/morphology/licenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceTitle: newTitle.trim(),
          datasetKey: newKey.trim(),
          datasetVersion: newVersion.trim(),
          termsUrl: newUrl.trim() || undefined,
          fileSha256: newSha.trim() || undefined
        })
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error ?? t("Could not register dataset.", "تعذر تسجيل مجموعة البيانات."));
      const created = j.dataset as LicenseDataset;
      setItems((old) => [created, ...old]);
      setCurrent(created);
      setDecision("restricted");
      setCommercial(false);
      setRedistribution(false);
      setUrl(created.terms_url ?? "");
      setSnapshot("");
      setRationale("");
      setEvents([]);
      setNewTitle("");
      setNewKey("");
      setNewVersion("1.0.0");
      setNewUrl("");
      setNewSha("");
      setShowAdd(false);
      setMessage(t("Candidate dataset registered as pending review.", "تم تسجيل مجموعة البيانات المرشحة بحالة قيد المراجعة."));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("Registration failed.", "فشل التسجيل."));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!current) return;
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    setBusy(true);
    setMessage("");
    setErrorMsg("");
    try {
      const r = await fetch("/api/admin/morphology/licenses/" + encodeURIComponent(current.id) + "/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,commercialUseAllowed:commercial,redistributionAllowed:redistribution,termsUrl:url,termsSnapshot:snapshot,rationale
        })
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.message ?? j.error ?? t("Decision failed", "فشل حفظ القرار"));
      const d = { ...current, ...j.dataset };
      setCurrent(d);
      setItems((old) => old.map((x) => (x.id === d.id ? d : x)));
      setRationale("");
      setMessage(t("Decision saved; audit event appended.", "تم حفظ القرار وإضافة حدث إلى سجل التدقيق."));
      await load(d);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("Request failed", "فشل الطلب"));
    } finally {
      setBusy(false);
    }
  }

  const status = (s: string) =>
    ({
      all: t("All", "الكل"),
      pending: t("Pending", "قيد المراجعة"),
      approved: t("Approved", "معتمد"),
      restricted: t("Restricted", "مقيّد"),
      rejected: t("Rejected", "مرفوض")
    })[s] ?? s;

  return (
    <main dir={ar ? "rtl" : "ltr"} className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={t("Administration / Data governance", "الإدارة / حوكمة البيانات")}
        title={t("Morphology source licenses", "تراخيص مصادر التحليل الصرفي")}
        description={t(
          "Verify published license terms before a dataset can be used. Approval requires explicit commercial-use and redistribution rights.",
          "تحقق من شروط الترخيص المنشورة قبل استخدام أي مجموعة بيانات. يتطلب الاعتماد إذناً صريحاً بالاستخدام التجاري وإعادة التوزيع."
        )}
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/${locale}/review/morphology`}>
                <ClipboardCheck className="size-4" />
                {t("Morphology review", "مراجعة الصرف")}
              </Link>
            </Button>
            <Button size="sm" type="button" onClick={() => setShowAdd((v) => !v)}>
              <Plus className="size-4" />
              {t("Register candidate", "تسجيل مصدر مرشح")}
            </Button>
          </>
        }
      />

      {showAdd && (
        <Card className="p-6">
          <form onSubmit={registerCandidate} className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold">{t("Register candidate morphology dataset", "تسجيل مجموعة بيانات صرفية مرشحة")}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {t(
                  "New datasets always start as pending with commercial-use and redistribution disabled until audited.",
                  "تبدأ المجموعات الجديدة دائماً بحالة قيد المراجعة مع تعطيل الاستخدام التجاري وإعادة التوزيع حتى اكتمال التدقيق."
                )}
              </p>
            </div>
            <Separator />
            <div className="grid gap-3 md:grid-cols-3">
              <LabeledField htmlFor="lic-title" label={t("Source title", "عنوان المصدر")}>
                <Input id="lic-title" required minLength={3} maxLength={200} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
              </LabeledField>
              <LabeledField htmlFor="lic-key" label={t("Dataset key", "معرّف المجموعة")}>
                <Input id="lic-key" dir="ltr" required minLength={2} maxLength={120} pattern="[a-zA-Z0-9._-]+" value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="quranic-corpus-v1" />
              </LabeledField>
              <LabeledField htmlFor="lic-version" label={t("Version", "الإصدار")}>
                <Input id="lic-version" dir="ltr" required maxLength={64} value={newVersion} onChange={(e) => setNewVersion(e.target.value)} />
              </LabeledField>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <LabeledField htmlFor="lic-url" label={t("Candidate terms URL (HTTPS, optional)", "رابط الشروط (HTTPS، اختياري)")}>
                <Input id="lic-url" dir="ltr" type="url" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} placeholder="https://" />
              </LabeledField>
              <LabeledField htmlFor="lic-sha" label={t("Archive SHA-256 (optional)", "بصمة الملف SHA-256 (اختياري)")}>
                <Input id="lic-sha" dir="ltr" pattern="[0-9a-fA-F]{64}" value={newSha} onChange={(e) => setNewSha(e.target.value)} placeholder="64 hex chars" />
              </LabeledField>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                {t("Cancel", "إلغاء")}
              </Button>
              <Button type="submit" disabled={busy}>
                {t("Save as pending", "حفظ قيد المراجعة")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {message && <StatusAlert tone="success">{message}</StatusAlert>}
      {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}

      <div className="flex flex-wrap gap-2" aria-label={t("Filter by license status", "تصفية حسب حالة الترخيص")}>
        {FILTER_OPTIONS.map((opt) => (
          <Button
            key={opt}
            type="button"
            size="sm"
            variant={filter === opt ? "default" : "outline"}
            aria-pressed={filter === opt}
            onClick={() => setFilter(opt)}
            className="text-xs"
          >
            {status(opt)} ({opt === "all" ? items.length : items.filter((d) => d.license_status === opt).length})
          </Button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(250px,.8fr)_minmax(0,1.7fr)]">
        <aside className="space-y-3">
          <h2 className="text-sm font-semibold">
            {t("Datasets", "مجموعات البيانات")} ({filteredItems.length})
          </h2>
          {filteredItems.length === 0 && (
            <Card className="p-0">
              <EmptyState
                className="min-h-36 py-8"
                icon={<Scale className="size-5 text-muted-foreground" />}
                description={t("No source datasets.", "لا توجد مجموعات بيانات.")}
              />
            </Card>
          )}
          {filteredItems.map((d) => (
            <Card
              key={d.id}
              className={`p-0 transition-colors ${current?.id === d.id ? "border-primary bg-accent/40" : "hover:bg-muted/50"}`}
            >
              <button
                type="button"
                onClick={() => void select(d)}
                className="w-full p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center justify-between gap-2 text-sm font-medium">
                  <span>{d.source_title}</span>
                  <Badge variant={d.license_status === "approved" ? "default" : "outline"} className="text-[10px]">
                    {status(d.license_status)}
                  </Badge>
                </span>
                <span className="mt-2 block font-mono text-xs text-muted-foreground">
                  {d.dataset_key} · {d.dataset_version}
                </span>
              </button>
            </Card>
          ))}
        </aside>

        <Card className="min-w-0 p-5 sm:p-6">
          {!current ? (
            <EmptyState
              className="min-h-40 py-8"
              icon={<Scale className="size-5 text-muted-foreground" />}
              description={t("Select a dataset.", "اختر مجموعة بيانات.")}
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">{current.source_title}</h2>
                  <p className="font-mono text-xs text-muted-foreground">
                    {current.dataset_key} · {current.dataset_version}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={()=>void refreshAll()} disabled={busy}>
                  <RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`} />
                  {t("Refresh", "تحديث")}
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Card className="flex-row items-center gap-2.5 bg-muted/40 p-3 shadow-none">
                  <Checkbox
                    id="lic-commercial"
                    checked={commercial}
                    onCheckedChange={(checked) => setCommercial(checked === true)}
                  />
                  <Label htmlFor="lic-commercial" className="cursor-pointer text-sm font-normal">
                    {t("Commercial use permitted", "الاستخدام التجاري مسموح")}
                  </Label>
                </Card>
                <Card className="flex-row items-center gap-2.5 bg-muted/40 p-3 shadow-none">
                  <Checkbox
                    id="lic-redistribution"
                    checked={redistribution}
                    onCheckedChange={(checked) => setRedistribution(checked === true)}
                  />
                  <Label htmlFor="lic-redistribution" className="cursor-pointer text-sm font-normal">
                    {t("Redistribution permitted", "إعادة التوزيع مسموحة")}
                  </Label>
                </Card>
              </div>

              <div className="space-y-4">
                <LabeledField htmlFor="lic-official-url" label={t("Official terms URL (HTTPS)", "رابط الشروط الرسمي (HTTPS)")}>
                  <Input id="lic-official-url" dir="ltr" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
                </LabeledField>
                <LabeledField
                  htmlFor="lic-snapshot"
                  label={t("Terms evidence snapshot", "نسخة نص الشروط")}
                  hint={<span className="font-mono tabular-nums">{snapshot.trim().length} / 20+</span>}
                >
                  <Textarea id="lic-snapshot" className="min-h-28" value={snapshot} onChange={(e) => setSnapshot(e.target.value)} />
                </LabeledField>
                <LabeledField
                  htmlFor="lic-rationale"
                  label={t("Decision rationale", "مبررات القرار")}
                  hint={<span className="font-mono tabular-nums">{rationale.trim().length} / 10+</span>}
                >
                  <Textarea id="lic-rationale" className="min-h-20" value={rationale} onChange={(e) => setRationale(e.target.value)} />
                </LabeledField>
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="lic-decision" className="text-sm font-medium">{t("Decision", "القرار")}</Label>
                  <Select dir={ar ? "rtl" : "ltr"} value={decision} onValueChange={(v) => setDecision(v as typeof decision)}>
                    <SelectTrigger id="lic-decision" className="w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="approved">{t("Approve", "اعتماد")}</SelectItem>
                      <SelectItem value="restricted">{t("Restrict", "تقييد")}</SelectItem>
                      <SelectItem value="rejected">{t("Reject", "رفض")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button disabled={busy || Boolean(validationError)} onClick={() => void submit()} className="ms-auto">
                    {busy ? <Spinner className="size-4" /> : <CheckCircle2 className="size-4" />}
                    {t("Record decision", "تسجيل القرار")}
                  </Button>
                </div>
                {decision === "approved" && (!commercial || !redistribution) && (
                  <p className="text-xs text-destructive">
                    {t("Both rights must be explicitly granted for approval.", "يجب منح الحقين صراحةً للاعتماد.")}
                  </p>
                )}
              </div>

              <Separator />

              <Collapsible open={history} onOpenChange={setHistory}>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm" className="px-0 text-sm font-medium">
                    <Clock3 className="size-4" />
                    {t("Immutable review history", "سجل المراجعات غير القابل للتعديل")} ({events.length})
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-3 space-y-3">
                  {events.length === 0 && (
                    <p className="text-xs text-muted-foreground">{t("No audit events recorded yet.", "لا توجد أحداث تدقيق مسجلة بعد.")}</p>
                  )}
                  {events.map((e) => {
                    const safeUrl = safeHttpsHref(e.terms_url);
                    return (
                      <Card key={e.id} className="gap-2 bg-muted/40 p-4 text-sm shadow-none">
                        <div className="flex justify-between gap-2">
                          <strong>
                            {e.previous_status ? `${status(e.previous_status)} → ` : ""}
                            {status(e.new_status)}
                          </strong>
                          <span className="font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">{formatDateTimeUtc(e.created_at)}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {e.reviewer_label} · {e.previous_status ?? t("Initial review", "مراجعة أولية")}
                        </p>
                        <p className="leading-6">{e.rationale}</p>
                        {safeUrl && (
                          <a className="inline-block text-xs text-primary underline" href={safeUrl} target="_blank" rel="noreferrer noopener">
                            {t("View official terms", "عرض الشروط الرسمية")}
                          </a>
                        )}
                        <Collapsible>
                          <CollapsibleTrigger asChild>
                            <Button variant="link" size="sm" className="h-auto px-0 text-xs text-muted-foreground">
                              {t("Evidence snapshot", "نسخة الدليل المحفوظة")}
                            </Button>
                          </CollapsibleTrigger>
                          <CollapsibleContent className="mt-2">
                            <p className="whitespace-pre-wrap rounded-[var(--radius)] border border-border bg-card p-3 text-xs leading-5">{e.terms_snapshot}</p>
                          </CollapsibleContent>
                        </Collapsible>
                        <p className="text-xs text-muted-foreground">
                          {t("Commercial", "تجاري")}: {e.commercial_use_allowed === true ? "✓" : "—"} · {t("Redistribution", "إعادة التوزيع")}:{" "}
                          {e.redistribution_allowed === true ? "✓" : "—"}
                        </p>
                      </Card>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
              {current.file_sha256 && <p className="break-all font-mono text-xs text-muted-foreground">SHA-256: {current.file_sha256}</p>}
            </div>
          )}
        </Card>
      </div>
    </main>
  );
}
