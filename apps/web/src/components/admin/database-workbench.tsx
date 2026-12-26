'use client';

import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  KeyRound,
  Lock,
  Play,
  Plus,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  Table2,
  Trash2,
  Wrench
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  DbOverview,
  DbQueryExecutionResult,
  DbTableInspection
} from '@qke/mcp';
import { PageHeader, StatStrip, StatusAlert } from '@/components/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTimeUtc, formatNumber } from '@/lib/format';

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'object') return JSON.stringify(val);
  const str = String(val);
  return str.length > 120 ? `${str.slice(0, 117)}...` : str;
}

export function DatabaseWorkbench({
  locale,
  initialOverview,
  initialInspection
}: {
  locale: string;
  initialOverview: DbOverview;
  initialInspection: DbTableInspection | null;
}) {
  const ar = locale === 'ar';
  const [activeTab, setActiveTab] = useState('tables');
  const [overview, setOverview] = useState<DbOverview>(initialOverview);
  const [inspection, setInspection] = useState<DbTableInspection | null>(initialInspection);
  const [selectedTable, setSelectedTable] = useState<string>(
    initialInspection?.table ?? initialOverview.tables[0]?.name ?? ''
  );
  const [tableFilter, setTableFilter] = useState('');
  const [rowSearch, setRowSearch] = useState('');
  const [tableSubView, setTableSubView] = useState<'rows' | 'schema' | 'indexes'>('rows');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // SQL Console state
  const [sqlMode, setSqlMode] = useState<'read' | 'write'>('read');
  const [sqlText, setSqlText] = useState(
    'SELECT surah_number, ayah_number, text_original FROM quran_verses ORDER BY surah_number, ayah_number LIMIT 10'
  );
  const [queryResult, setQueryResult] = useState<DbQueryExecutionResult | null>(null);

  // Row deletion confirm dialog
  const [pendingDelete, setPendingDelete] = useState<{ table: string; primaryKey: Record<string, unknown> } | null>(null);
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [editorValues, setEditorValues] = useState<Record<string, string>>({});
  const [editorPrimaryKey, setEditorPrimaryKey] = useState<Record<string, unknown>>({});

  // Maintenance state
  const [maintenanceReport, setMaintenanceReport] = useState<{
    operation: string;
    ok: boolean;
    details: Record<string, unknown>;
    durationMs: number;
  } | null>(null);
  const [confirmVacuumOpen, setConfirmVacuumOpen] = useState(false);

  const filteredTables = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    if (!q) return overview.tables;
    return overview.tables.filter((t) => t.name.toLowerCase().includes(q));
  }, [overview.tables, tableFilter]);

  async function refreshOverview() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/database', { cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to load database overview.');
      setOverview(payload.overview);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Refresh failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function loadTable(tableName: string, page = 1, search = rowSearch) {
    if (!tableName) return;
    setSelectedTable(tableName);
    setBusy(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        table: tableName,
        page: String(page),
        pageSize: '25'
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await fetch(`/api/admin/database?${qs.toString()}`, { cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to inspect table.');
      setInspection(payload.inspection);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Table inspection failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunSql() {
    if (!sqlText.trim()) {
      toast.error(ar ? 'أدخل استعلام SQL أولاً' : 'Enter a SQL statement first');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'query',
          sql: sqlText,
          mode: sqlMode,
          maxRows: 200
        })
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'SQL execution failed');
      setQueryResult(payload.result);
      toast.success(
        ar
          ? `تم تنفيذ الاستعلام (${formatNumber(payload.result.totalReturned || payload.result.rowCount)} صف)`
          : `Query completed (${formatNumber(payload.result.totalReturned || payload.result.rowCount)} rows)`
      );
      if (sqlMode === 'write') {
        void refreshOverview();
        if (selectedTable) void loadTable(selectedTable, 1);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Query failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRow() {
    if (!pendingDelete) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/database', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pendingDelete)
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.message || payload.error || 'Delete failed');
      toast.success(ar ? 'تم حذف الصف بنجاح' : 'Record deleted');
      const table = pendingDelete.table;
      setPendingDelete(null);
      await Promise.all([refreshOverview(), loadTable(table, inspection?.page ?? 1)]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  function openEditor(mode: 'create' | 'edit', row?: Record<string, unknown>) {
    if (!inspection) return;
    const primaryKey = Object.fromEntries(inspection.primaryKeyColumns.map((key) => [key, row?.[key]]));
    const initial: Record<string, string> = {};
    for (const column of inspection.columns) {
      if (column.generated || /^(password_hash|key_sha256|token_sha256|code_sha256|client_secret_sha256|email_hash|ip_hash)$/i.test(column.name) || (mode === 'edit' && column.primaryKey)) continue;
      const value = row?.[column.name];
      initial[column.name] = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
    setEditorPrimaryKey(primaryKey);
    setEditorValues(initial);
    setEditorMode(mode);
  }

  async function saveRecord() {
    if (!inspection || !editorMode) return;
    const values: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(editorValues)) {
      const column = inspection.columns.find((item) => item.name === key);
      if (!column) continue;
      const value = raw.trim();
      if (value === '' && !column.notNull) { values[key] = null; continue; }
      if (column.type.toLowerCase().includes('json')) {
        try { values[key] = value ? JSON.parse(value) : null; }
        catch { toast.error(`${key}: ${ar ? 'صيغة JSON غير صحيحة' : 'Invalid JSON'}`); return; }
      } else if (/int|numeric|decimal|real|double|serial/i.test(column.type)) {
        if (value === '' && column.notNull) { values[key] = ''; continue; }
        const number = Number(value);
        if (!Number.isFinite(number)) { toast.error(`${key}: ${ar ? 'قيمة رقمية غير صحيحة' : 'Enter a valid number'}`); return; }
        values[key] = number;
      } else if (/bool/i.test(column.type)) {
        values[key] = value === 'true' || value === '1';
      } else {
        values[key] = value;
      }
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/database', {
        method: editorMode === 'create' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: inspection.table, values, ...(editorMode === 'edit' ? { primaryKey: editorPrimaryKey } : {}) })
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.message || payload.error || 'Save failed');
      toast.success(ar ? 'تم حفظ السجل' : 'Record saved');
      setEditorMode(null);
      await Promise.all([refreshOverview(), loadTable(inspection.table, 1)]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Save failed';
      setErrorMsg(msg); toast.error(msg);
    } finally { setBusy(false); }
  }

  async function handleMaintenance(operation: 'integrity_check' | 'analyze' | 'checkpoint' | 'vacuum') {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/database', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'maintenance', operation })
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Maintenance failed');
      setMaintenanceReport(payload.maintenance);
      toast.success(
        ar
          ? `اكتملت عملية ${operation}`
          : `Maintenance "${operation}" completed`
      );
      await refreshOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Maintenance failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const sqlPresets = [
    {
      label: ar ? 'إحصاء السور' : 'Surahs count',
      sql: 'SELECT COUNT(*) AS surahs_total FROM quran_surahs'
    },
    {
      label: ar ? 'أول ١٠ آيات' : 'First 10 verses',
      sql: 'SELECT surah_number, ayah_number, text_original FROM quran_verses ORDER BY surah_number, ayah_number LIMIT 10'
    },
    {
      label: ar ? 'المستخدمون (مقنّع)' : 'Users (redacted)',
      sql: 'SELECT id, email, display_name, password_hash, status, created_at FROM qke_users ORDER BY created_at DESC LIMIT 20'
    },
    {
      label: ar ? 'مجموعات الأنماط' : 'Pattern collections',
      sql: 'SELECT slug, title_ar, collection_kind, review_status FROM qke_pattern_collections ORDER BY updated_at DESC LIMIT 20'
    },
    {
      label: ar ? 'أحدث سجلات MCP' : 'Recent MCP audit',
      sql: 'SELECT tool_name, auth_method, outcome, duration_ms, created_at FROM qke_mcp_audit_logs ORDER BY created_at DESC LIMIT 20'
    }
  ];

  const totalPages = inspection ? Math.max(1, Math.ceil(inspection.totalRows / inspection.pageSize)) : 1;

  return (
    <main className="container-shell min-w-0 space-y-6 overflow-x-hidden py-6">
      <PageHeader
        eyebrow={ar ? 'البنية التحتية والبيانات' : 'Infrastructure & Storage'}
        icon={<Database className="size-3.5" />}
        title={ar ? 'إدارة قاعدة البيانات والمخططات' : 'Database Management Console'}
        description={
          ar
            ? 'فحص الجداول والمفاتيح والفهارس، تشغيل استعلامات SQL المحمية، وصيانة المحرك وتصدير النسخ الاحتياطية.'
            : 'Inspect tables, foreign keys, and indexes, execute guarded SQL queries, run maintenance diagnostics, and export redacted backups.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void refreshOverview();
                if (selectedTable) void loadTable(selectedTable, inspection?.page ?? 1);
              }}
              disabled={busy}
              className="gap-1.5"
            >
              <RefreshCw className={busy ? 'size-3.5 animate-spin' : 'size-3.5'} />
              <span>{ar ? 'تحديث' : 'Refresh'}</span>
            </Button>
            <Button size="sm" asChild className="gap-1.5">
              <a href="/api/admin/database?action=export&download=1" download="midad-db-snapshot.json">
                <Download className="size-3.5" />
                <span>{ar ? 'تصدير نسخة JSON' : 'Export snapshot'}</span>
              </a>
            </Button>
          </div>
        }
      />

      {errorMsg && <StatusAlert tone="error" title={errorMsg} />}

      <StatStrip
        items={[
          {
            label: ar ? 'المحرك الحالي' : 'Active engine',
            value: overview.driver.toUpperCase()
          },
          {
            label: ar ? 'الجداول والعروض' : 'Tables & views',
            value: `${formatNumber(overview.tableCount)} / ${formatNumber(overview.viewCount)}`
          },
          {
            label: ar ? 'إجمالي الصفوف' : 'Total rows',
            value: formatNumber(overview.totalRows)
          },
          {
            label: ar ? 'حجم التخزين' : 'Storage footprint',
            value: formatBytes(overview.databaseSizeBytes)
          }
        ]}
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0 space-y-4">
        <TabsList className="flex w-full flex-wrap justify-start gap-1 p-1 group-data-[orientation=horizontal]/tabs:!h-auto">
          <TabsTrigger className="flex-initial" value="tables">
            {ar ? 'الجداول والمخطط' : 'Tables & Schema'}
          </TabsTrigger>
          <TabsTrigger className="flex-initial" value="sql">
            {ar ? 'وحدة SQL المحمية' : 'SQL Console'}
          </TabsTrigger>
          <TabsTrigger className="flex-initial" value="maintenance">
            {ar ? 'الصيانة والنسخ الاحتياطي' : 'Maintenance & Backups'}
          </TabsTrigger>
          <TabsTrigger className="flex-initial" value="migrations">
            {ar ? 'الترحيلات والتخزين' : 'Migrations & Storage'}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Tables & Schema Explorer */}
        <TabsContent value="tables" className="min-w-0">
          <div className="grid min-w-0 gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
            <Card className="min-w-0">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">{ar ? 'كائنات قاعدة البيانات' : 'Schema objects'}</CardTitle>
                <div className="relative pt-1">
                  <Search className="pointer-events-none absolute top-3.5 start-2.5 size-3.5 text-muted-foreground" />
                  <Input
                    value={tableFilter}
                    onChange={(e) => setTableFilter(e.target.value)}
                    placeholder={ar ? 'تصفية الجداول…' : 'Filter tables…'}
                    className="h-8 ps-8 text-xs"
                  />
                </div>
              </CardHeader>
              <CardContent className="max-h-[540px] space-y-1 overflow-auto p-2 pt-0">
                {filteredTables.map((t) => {
                  const selected = t.name === selectedTable;
                  return (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => void loadTable(t.name, 1, '')}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-start text-xs transition-colors ${
                        selected
                          ? 'bg-primary text-primary-foreground'
                          : 'hover:bg-muted/70 text-foreground'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {t.isImmutable ? (
                          <Lock className="size-3 shrink-0 opacity-80" aria-label="Immutable" />
                        ) : (
                          <Table2 className="size-3 shrink-0 opacity-75" />
                        )}
                        <span className="truncate font-mono" dir="ltr">
                          {t.name}
                        </span>
                      </span>
                      <span className={`shrink-0 font-mono text-[11px] tabular-nums ${selected ? 'opacity-90' : 'text-muted-foreground'}`}>
                        {formatNumber(t.estimatedRows)}
                      </span>
                    </button>
                  );
                })}
              </CardContent>
            </Card>

            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="border-b border-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="flex items-center gap-2 font-mono text-base" dir="ltr">
                      <span>{inspection?.table || selectedTable || '—'}</span>
                      {inspection?.isImmutable && <Lock className="size-3.5 text-muted-foreground" />}
                    </CardTitle>
                    <CardDescription className="text-xs tabular-nums">
                      {inspection
                        ? ar
                          ? `${formatNumber(inspection.totalRows)} صف · ${formatNumber(inspection.columns.length)} عمود · ${formatNumber(inspection.indexes.length)} فهرس`
                          : `${formatNumber(inspection.totalRows)} rows · ${formatNumber(inspection.columns.length)} columns · ${formatNumber(inspection.indexes.length)} indexes`
                        : ar
                          ? 'اختر جدولاً من القائمة لعرض محتواه.'
                          : 'Select a table from the list to inspect.'}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1 rounded-md border border-border bg-muted/40 p-0.5">
                    {(['rows', 'schema', 'indexes'] as const).map((view) => (
                      <button
                        key={view}
                        type="button"
                        onClick={() => setTableSubView(view)}
                        className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          tableSubView === view
                            ? 'bg-background text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {view === 'rows'
                          ? ar
                            ? 'الصفوف'
                            : 'Data Rows'
                          : view === 'schema'
                            ? ar
                              ? 'الأعمدة والعلاقات'
                              : 'Schema & FK'
                            : ar
                              ? 'الفهارس'
                              : 'Indexes'}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="min-w-0 space-y-4 pt-4">
                {inspection?.isImmutable && (
                  <StatusAlert
                    tone="info"
                    title={
                      ar
                        ? 'جدول تدقيق وحوكمة غير قابل للتعديل'
                        : 'Immutable governance & audit table'
                    }
                  >
                    {ar
                      ? 'لحماية سلامة السجل، تُمنع عمليات الحذف والتعديل المباشر على هذا الجدول وتُقنّع حقول الأسرار تلقائياً.'
                      : 'Direct row edits and deletions are blocked for tamper-evidence. Secret columns remain redacted.'}
                  </StatusAlert>
                )}

                {tableSubView === 'rows' && inspection && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Input
                          value={rowSearch}
                          onChange={(e) => setRowSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void loadTable(inspection.table, 1, rowSearch);
                          }}
                          placeholder={ar ? 'بحث داخل الصفوف…' : 'Search rows…'}
                          className="max-w-xs text-xs"
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void loadTable(inspection.table, 1, rowSearch)}
                          disabled={busy}
                        >
                          {ar ? 'بحث' : 'Search'}
                        </Button>
                      </div>
                      {!inspection.isImmutable && inspection.tableType === 'table' && inspection.primaryKeyColumns.length > 0 && (
                        <Button size="sm" onClick={() => openEditor('create')} disabled={busy} className="gap-1.5">
                          <Plus className="size-3.5" />{ar ? 'إضافة سجل' : 'Create record'}
                        </Button>
                      )}
                      <div className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                        <span>
                          {ar
                            ? `صفحة ${formatNumber(inspection.page)} من ${formatNumber(totalPages)}`
                            : `Page ${formatNumber(inspection.page)} of ${formatNumber(totalPages)}`}
                        </span>
                        <Button
                          variant="outline"
                          size="icon"
                          className="size-7"
                          disabled={busy || inspection.page <= 1}
                          aria-label={ar ? 'الصفحة السابقة' : 'Previous page'}
                          onClick={() => void loadTable(inspection.table, inspection.page - 1)}
                        >
                          {ar ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="size-7"
                          disabled={busy || inspection.page >= totalPages}
                          aria-label={ar ? 'الصفحة التالية' : 'Next page'}
                          onClick={() => void loadTable(inspection.table, inspection.page + 1)}
                        >
                          {ar ? <ChevronLeft className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                        </Button>
                      </div>
                    </div>

                    <div className="max-w-full overflow-x-auto rounded-md border border-border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            {inspection.columns.map((c) => (
                              <TableHead key={c.name} className="whitespace-nowrap font-mono text-[11px]" dir="ltr">
                                {c.name}
                                {c.primaryKey ? ' *' : ''}
                              </TableHead>
                            ))}
                            {!inspection.isImmutable &&
                              inspection.tableType === 'table' &&
                              inspection.primaryKeyColumns.length > 0 && (
                                <TableHead className="w-24 text-end">{ar ? 'إجراءات' : 'Actions'}</TableHead>
                              )}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {inspection.rows.length === 0 ? (
                            <TableRow>
                              <TableCell
                                colSpan={inspection.columns.length + (!inspection.isImmutable && inspection.tableType === 'table' && inspection.primaryKeyColumns.length > 0 ? 1 : 0)}
                                className="py-10 text-center text-sm text-muted-foreground"
                              >
                                {ar ? 'لا توجد صفوف مطابقة في هذا الجدول.' : 'No matching rows in this table.'}
                              </TableCell>
                            </TableRow>
                          ) : (
                            inspection.rows.map((row, idx) => {
                              const pkCol = inspection.primaryKeyColumns[0];
                              const pkVal = pkCol ? row[pkCol] : undefined;
                              return (
                                <TableRow key={idx}>
                                  {inspection.columns.map((c) => (
                                    <TableCell
                                      key={c.name}
                                      className="max-w-[260px] truncate font-mono text-[11px] tabular-nums"
                                      dir="ltr"
                                    >
                                      {formatCellValue(row[c.name])}
                                    </TableCell>
                                  ))}
                                  {!inspection.isImmutable && inspection.tableType === 'table' && inspection.primaryKeyColumns.length > 0 && (
                                    <TableCell className="text-end">
                                      <div className="inline-flex items-center gap-1">
                                        <Button variant="ghost" size="icon" className="size-7" aria-label={ar ? 'تعديل السجل' : 'Edit record'} onClick={() => openEditor('edit', row)}>
                                          <Pencil className="size-3.5" />
                                        </Button>
                                        <Button variant="ghost" size="icon" className="size-7 text-destructive hover:text-destructive" aria-label={ar ? 'حذف السجل' : 'Delete record'} onClick={() => setPendingDelete({ table: inspection.table, primaryKey: Object.fromEntries(inspection.primaryKeyColumns.map((key) => [key, row[key]])) })}>
                                          <Trash2 className="size-3.5" />
                                        </Button>
                                      </div>
                                    </TableCell>
                                  )}
                                </TableRow>
                              );
                            })
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                )}

                {tableSubView === 'schema' && inspection && (
                  <div className="space-y-4">
                    <div className="overflow-x-auto rounded-md border border-border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{ar ? 'العمود' : 'Column'}</TableHead>
                            <TableHead>{ar ? 'النوع' : 'Type'}</TableHead>
                            <TableHead>{ar ? 'إلزامي' : 'Nullable'}</TableHead>
                            <TableHead>{ar ? 'المفتاح' : 'Key'}</TableHead>
                            <TableHead>{ar ? 'القيمة الافتراضية' : 'Default'}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {inspection.columns.map((c) => (
                            <TableRow key={c.name}>
                              <TableCell className="font-mono text-xs font-medium" dir="ltr">
                                {c.name}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground" dir="ltr">
                                {c.type}
                              </TableCell>
                              <TableCell className="text-xs">{c.notNull ? 'NOT NULL' : 'NULL'}</TableCell>
                              <TableCell className="text-xs">
                                {c.primaryKey ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-primary">
                                    <KeyRound className="size-3" />
                                    PK
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground" dir="ltr">
                                {c.defaultValue ?? '—'}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    {inspection.foreignKeys.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold text-foreground">
                          {ar ? 'المفاتيح الأجنبية (Foreign Keys)' : 'Foreign Keys'}
                        </h3>
                        <div className="overflow-x-auto rounded-md border border-border">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{ar ? 'العمود' : 'Column'}</TableHead>
                                <TableHead>{ar ? 'الجدول المرجعي' : 'References'}</TableHead>
                                <TableHead>ON DELETE</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {inspection.foreignKeys.map((fk, idx) => (
                                <TableRow key={idx}>
                                  <TableCell className="font-mono text-xs" dir="ltr">{fk.column}</TableCell>
                                  <TableCell className="font-mono text-xs" dir="ltr">
                                    {fk.referencedTable}.{fk.referencedColumn}
                                  </TableCell>
                                  <TableCell className="font-mono text-xs text-muted-foreground" dir="ltr">
                                    {fk.onDelete}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {tableSubView === 'indexes' && inspection && (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{ar ? 'اسم الفهرس' : 'Index name'}</TableHead>
                          <TableHead>{ar ? 'فريد' : 'Unique'}</TableHead>
                          <TableHead>{ar ? 'الأعمدة' : 'Columns'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {inspection.indexes.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={3} className="py-8 text-center text-sm text-muted-foreground">
                              {ar ? 'لا توجد فهارس معرفة لهذا الجدول.' : 'No secondary indexes defined.'}
                            </TableCell>
                          </TableRow>
                        ) : (
                          inspection.indexes.map((ix) => (
                            <TableRow key={ix.name}>
                              <TableCell className="font-mono text-xs" dir="ltr">{ix.name}</TableCell>
                              <TableCell className="text-xs">{ix.unique ? 'UNIQUE' : 'INDEX'}</TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground" dir="ltr">
                                {ix.columns.join(', ') || '—'}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 2: SQL Console */}
        <TabsContent value="sql" className="min-w-0 space-y-4">
          <Card className="min-w-0">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{ar ? 'منفّذ استعلامات SQL المحمي' : 'Guarded SQL Console'}</CardTitle>
                  <CardDescription>
                    {ar
                      ? 'يمنع الاستعلامات المتعددة وأوامر DROP/ALTER/TRUNCATE ويقنّع قيم كلمات المرور والرموز تلقائياً.'
                      : 'Blocks multi-statements and DDL (DROP/ALTER/TRUNCATE), requires WHERE on updates/deletes, and automatically redacts secret columns.'}
                  </CardDescription>
                </div>
                <Select value={sqlMode} onValueChange={(v) => setSqlMode(v === 'write' ? 'write' : 'read')}>
                  <SelectTrigger className="w-[190px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="read">{ar ? 'وضع القراءة فقط (SELECT)' : 'Read-only (SELECT/WITH)'}</SelectItem>
                    <SelectItem value="write">{ar ? 'تعديل محمي (INSERT/UPDATE/DELETE)' : 'Guarded write (DML + WHERE)'}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {sqlMode === 'write' && (
                <StatusAlert
                  tone="info"
                  icon={<ShieldAlert className="size-4 text-amber-600" />}
                  title={
                    ar
                      ? 'وضع التعديل المحمي مفعّل'
                      : 'Guarded write mode active'
                  }
                >
                  {ar
                    ? 'يُسمح بـ INSERT أو UPDATE/DELETE مع شرط WHERE فقط. الجداول غير القابلة للتعديل محظورة وتُوثّق كل عملية في سجل التدقيق.'
                    : 'Only INSERT or UPDATE/DELETE with an explicit WHERE clause is allowed. Immutable audit tables remain blocked and every mutation is logged.'}
                </StatusAlert>
              )}

              <div className="flex flex-wrap gap-1.5">
                {sqlPresets.map((p) => (
                  <Button
                    key={p.label}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                      setSqlMode('read');
                      setSqlText(p.sql);
                    }}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="qke-sql-editor">{ar ? 'جملة SQL' : 'SQL statement'}</Label>
                <Textarea
                  id="qke-sql-editor"
                  value={sqlText}
                  onChange={(e) => setSqlText(e.target.value)}
                  rows={5}
                  dir="ltr"
                  className="font-mono text-xs"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {queryResult
                    ? ar
                      ? `آخر تنفيذ: ${queryResult.durationMs}ms · ${queryResult.statementKind}`
                      : `Last run: ${queryResult.durationMs}ms · ${queryResult.statementKind}`
                    : ar
                      ? 'الحد الأقصى ٢٠٠ صف في القراءة.'
                      : 'Max 200 rows per read query.'}
                </span>
                <Button onClick={() => void handleRunSql()} disabled={busy} className="gap-1.5">
                  <Play className="size-3.5" />
                  <span>{ar ? 'تنفيذ الاستعلام' : 'Run query'}</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          {queryResult && (
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm tabular-nums">
                  {ar
                    ? `النتائج (${formatNumber(queryResult.totalReturned)} صف${queryResult.truncated ? ' — مقتطعة' : ''})`
                    : `Results (${formatNumber(queryResult.totalReturned)} row(s)${queryResult.truncated ? ' — truncated' : ''})`}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {queryResult.rows.length === 0 ? (
                  <p className="p-6 text-sm text-muted-foreground tabular-nums">
                    {ar
                      ? `اكتمل الأمر بنجاح. الصفوف المتأثرة: ${formatNumber(queryResult.rowCount)}.`
                      : `Statement completed. Affected rows: ${formatNumber(queryResult.rowCount)}.`}
                  </p>
                ) : (
                  <div className="max-w-full overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {queryResult.columns.map((col) => (
                            <TableHead key={col} className="whitespace-nowrap font-mono text-[11px]" dir="ltr">
                              {col}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {queryResult.rows.map((row, rIdx) => (
                          <TableRow key={rIdx}>
                            {queryResult.columns.map((col) => (
                              <TableCell key={col} className="max-w-[280px] truncate font-mono text-[11px]" dir="ltr">
                                {formatCellValue(row[col])}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Tab 3: Maintenance & Backups */}
        <TabsContent value="maintenance" className="min-w-0 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Wrench className="size-4 text-muted-foreground" />
                  <span>{ar ? 'صيانة المحرك وفحص السلامة' : 'Engine maintenance & diagnostics'}</span>
                </CardTitle>
                <CardDescription>
                  {ar
                    ? 'تشغيل فحص السلامة المرجعية وتحديث إحصاءات المخطط وضغط ملف التخزين.'
                    : 'Verify structural/foreign-key integrity, refresh query planner statistics, checkpoint WAL, or vacuum storage.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleMaintenance('integrity_check')}
                  className="justify-start gap-2"
                >
                  <Activity className="size-4" />
                  <span>{ar ? 'فحص السلامة' : 'Integrity check'}</span>
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleMaintenance('analyze')}
                  className="justify-start gap-2"
                >
                  <Database className="size-4" />
                  <span>ANALYZE</span>
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleMaintenance('checkpoint')}
                  className="justify-start gap-2"
                >
                  <RefreshCw className="size-4" />
                  <span>{ar ? 'نقطة تحقق WAL' : 'WAL checkpoint'}</span>
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirmVacuumOpen(true)}
                  className="justify-start gap-2"
                >
                  <Wrench className="size-4" />
                  <span>VACUUM</span>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Download className="size-4 text-muted-foreground" />
                  <span>{ar ? 'تصدير نسخة احتياطية مقنّعة' : 'Redacted JSON snapshot export'}</span>
                </CardTitle>
                <CardDescription>
                  {ar
                    ? 'تنزيل لقطة كاملة للبنية والصفوف مع إخفاء تجزئات كلمات المرور ومفاتيح MCP وإرفاق بصمة SHA-256.'
                    : 'Download full schema and bounded table rows with secret hashes redacted and SHA-256 integrity verification.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground tabular-nums">
                  {ar
                    ? `${formatNumber(overview.tableCount)} جدولاً · ${formatNumber(overview.totalRows)} صف · المحرك: ${overview.driver.toUpperCase()}`
                    : `${formatNumber(overview.tableCount)} tables · ${formatNumber(overview.totalRows)} rows · Engine: ${overview.driver.toUpperCase()}`}
                </p>
                <Button asChild className="gap-1.5">
                  <a href="/api/admin/database?action=export&download=1" download="midad-db-snapshot.json">
                    <Download className="size-3.5" />
                    <span>{ar ? 'تنزيل ملف JSON الآن' : 'Download snapshot JSON'}</span>
                  </a>
                </Button>
              </CardContent>
            </Card>
          </div>

          {maintenanceReport && (
            <StatusAlert
              tone={maintenanceReport.ok ? 'success' : 'error'}
              title={
                ar
                  ? `نتيجة ${maintenanceReport.operation} (${maintenanceReport.durationMs}ms)`
                  : `Maintenance ${maintenanceReport.operation} (${maintenanceReport.durationMs}ms)`
              }
            >
              <pre className="mt-2 overflow-auto rounded border border-border/60 bg-background/70 p-2 font-mono text-[11px]" dir="ltr">
                {JSON.stringify(maintenanceReport.details, null, 2)}
              </pre>
            </StatusAlert>
          )}
        </TabsContent>

        {/* Tab 4: Migrations & Storage */}
        <TabsContent value="migrations" className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{ar ? 'معلومات المحرك والتخزين' : 'Engine & storage details'}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-md border border-border bg-muted/30 p-3">
                <div className="text-muted-foreground">{ar ? 'إصدار المحرك' : 'Engine version'}</div>
                <div className="mt-1 font-mono font-medium" dir="ltr">{overview.engineVersion}</div>
              </div>
              <div className="rounded-md border border-border bg-muted/30 p-3">
                <div className="text-muted-foreground">{ar ? 'وضع السجل / التجمع' : 'Journal / pool mode'}</div>
                <div className="mt-1 font-mono font-medium" dir="ltr">{overview.journalOrCacheInfo}</div>
              </div>
              <div className="rounded-md border border-border bg-muted/30 p-3 sm:col-span-2">
                <div className="text-muted-foreground">{ar ? 'مسار / اسم القاعدة' : 'Database target'}</div>
                <div className="mt-1 break-all font-mono font-medium" dir="ltr">{overview.databaseName}</div>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base">{ar ? 'سجل ترحيلات المخطط' : 'Schema migrations'}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{ar ? 'الإصدار' : 'Migration version'}</TableHead>
                    <TableHead>{ar ? 'وقت التطبيق (UTC)' : 'Applied at (UTC)'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overview.migrations.map((m) => (
                    <TableRow key={m.version}>
                      <TableCell className="font-mono text-xs" dir="ltr">{m.version}</TableCell>
                      <TableCell className="font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
                        {m.appliedAt ? formatDateTimeUtc(m.appliedAt) : ar ? 'مدمج في القالب' : 'Unified schema'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {editorMode && inspection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditorMode(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="record-editor-title" className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl">
            <header className="border-b border-border p-5"><h2 id="record-editor-title" className="font-semibold">{editorMode === 'create' ? (ar ? 'إنشاء سجل جديد' : 'Create record') : (ar ? 'تعديل السجل' : 'Edit record')}</h2><p className="mt-1 text-xs text-muted-foreground font-mono" dir="ltr">{inspection.table}</p></header>
            <div className="grid gap-4 overflow-y-auto p-5 sm:grid-cols-2">
              {Object.entries(editorValues).map(([key, value]) => {
                const column = inspection.columns.find((item) => item.name === key)!;
                const multiline = column.type.toLowerCase().includes('json') || /text/i.test(column.type);
                return <div key={key} className="min-w-0 space-y-1.5"><Label htmlFor={`record-${key}`} className="font-mono text-xs" dir="ltr">{key}{column.notNull ? ' *' : ''} <span className="text-muted-foreground">· {column.type}</span></Label>{multiline ? <Textarea id={`record-${key}`} value={value} onChange={(event) => setEditorValues((prev) => ({...prev,[key]:event.target.value}))} rows={3} className="font-mono text-xs" /> : column.type.toLowerCase().includes('bool') ? <Select value={value || 'false'} onValueChange={(next) => setEditorValues((prev) => ({...prev,[key]:next}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="true">true</SelectItem><SelectItem value="false">false</SelectItem></SelectContent></Select> : <Input id={`record-${key}`} value={value} onChange={(event) => setEditorValues((prev) => ({...prev,[key]:event.target.value}))} className="font-mono text-xs" />}</div>;
              })}
              {Object.keys(editorValues).length === 0 && <p className="text-sm text-muted-foreground">{ar ? 'لا توجد حقول قابلة للتحرير.' : 'No editable fields are available.'}</p>}
            </div>
            <footer className="flex justify-end gap-2 border-t border-border p-4"><Button variant="outline" onClick={() => setEditorMode(null)} disabled={busy}>{ar ? 'إلغاء' : 'Cancel'}</Button><Button onClick={() => void saveRecord()} disabled={busy || Object.keys(editorValues).length === 0}>{busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : (ar ? 'حفظ السجل' : 'Save record')}</Button></footer>
          </section>
        </div>
      )}

      {/* Delete row confirmation */}
      <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ar ? 'تأكيد حذف الصف' : 'Confirm row deletion'}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && (
                <span>
                  {ar ? `سيتم حذف السجل من الجدول ${pendingDelete.table} نهائياً.` : `Permanently delete this record from "${pendingDelete.table}".`}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ar ? 'إلغاء' : 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDeleteRow()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {ar ? 'حذف نهائي' : 'Delete row'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm VACUUM */}
      <AlertDialog open={confirmVacuumOpen} onOpenChange={setConfirmVacuumOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ar ? 'تأكيد تشغيل VACUUM' : 'Confirm VACUUM operation'}</AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? 'تقوم عملية VACUUM بإعادة بناء المساحة الفارغة في قاعدة البيانات وقد تستغرق عدة ثوانٍ على قواعد البيانات الكبيرة.'
                : 'VACUUM reclaims unused storage pages and may temporarily acquire locks on large tables.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ar ? 'إلغاء' : 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmVacuumOpen(false);
                void handleMaintenance('vacuum');
              }}
            >
              {ar ? 'متابعة التنفيذ' : 'Run VACUUM'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
