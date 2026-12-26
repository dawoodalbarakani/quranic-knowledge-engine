'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Wrench,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import { McpSandbox } from '@/components/admin/mcp-sandbox';
import { PageHeader, StatStrip, StatusAlert } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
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

export interface McpApiKeyRow {
  id: string;
  label: string;
  owner_email: string | null;
  key_prefix: string;
  token_kind: string;
  scopes: string[];
  status: string;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface McpOAuthClientRow {
  id: string;
  client_id: string;
  client_name: string;
  client_type: 'public' | 'confidential';
  redirect_uris: string[];
  grant_types: string[];
  allowed_scopes: string[];
  registration_source: 'admin' | 'dcr' | 'cimd';
  status: string;
  created_at: string;
}

export interface McpToolRow {
  name: string;
  title: string;
  titleAr: string;
  description: string;
  domain: string;
  requiredScope: string;
  readOnly: boolean;
  destructive: boolean;
  outputTemplate: string | null;
  inputSchema?: {
    type?: string;
    properties: Record<string, unknown>;
    required?: string[];
  };
  enabled: boolean;
  requiresConfirmation: boolean;
  rateLimitPerMin: number;
}

export interface McpConfirmationRow {
  id: string;
  actor_label: string | null;
  client_name: string | null;
  tool_name: string;
  args: Record<string, unknown>;
  preview: { summary: string; before?: unknown; after?: unknown; warnings?: string[] };
  status: 'pending' | 'executed' | 'cancelled' | 'expired';
  expires_at: string;
  created_at: string;
}

export interface McpAuditRow {
  id: string;
  actor_label: string | null;
  auth_method: string;
  client_name: string | null;
  tool_name: string;
  action_kind: string;
  outcome: 'ok' | 'denied' | 'dry_run' | 'error';
  error_message: string | null;
  duration_ms: number;
  created_at: string;
}

export interface McpPluginBundle {
  manifest: Record<string, unknown>;
  mcpConfig: Record<string, unknown>;
  skills: Array<{
    path: string;
    titleAr: string;
    titleEn: string;
    description: string;
    content: string;
  }>;
}

export interface McpAdminSnapshot {
  endpoint: string;
  baseUrl: string;
  driver: string;
  supportedScopes: string[];
  scopeCatalog?: Record<string, { labelEn: string; labelAr: string; permission?: string; admin?: boolean }>;
  prompts?: Array<{ name: string; description?: string }>;
  discovery: {
    protectedResource: string;
    authorizationServer: string;
    register: string;
    authorize: string;
    token: string;
    revoke: string;
    introspect: string;
  };
  apiKeys: McpApiKeyRow[];
  oauthClients: McpOAuthClientRow[];
  tools: McpToolRow[];
  confirmations: McpConfirmationRow[];
  audit: { total: number; logs: McpAuditRow[] };
  pluginBundle: McpPluginBundle;
}

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'active' || status === 'ok' || status === 'executed') return 'default';
  if (status === 'revoked' || status === 'denied' || status === 'error' || status === 'cancelled') return 'destructive';
  if (status === 'disabled' || status === 'expired') return 'outline';
  return 'secondary';
}

function downloadJsonFile(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadTextFile(filename: string, text: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function McpWorkbench({
  locale,
  initialData
}: {
  locale: string;
  initialData: McpAdminSnapshot;
}) {
  const ar = locale === 'ar';
  const [data, setData] = useState<McpAdminSnapshot>(initialData);
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // One-time revealed secret modal
  const [revealed, setRevealed] = useState<{ title: string; value: string; note: string } | null>(null);

  // Create API key state
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyLabel, setKeyLabel] = useState('');
  const [keyKind, setKeyKind] = useState<'api_key' | 'bearer_pat'>('api_key');
  const [keyExpiry, setKeyExpiry] = useState('90');
  const [keyScopes, setKeyScopes] = useState<string[]>(['quran:read', 'search:read', 'collections:read']);

  // Create OAuth client state
  const [oauthOpen, setOauthOpen] = useState(false);
  const [oauthName, setOauthName] = useState('');
  const [oauthType, setOauthType] = useState<'public' | 'confidential'>('public');
  const [oauthRedirects, setOauthRedirects] = useState('https://chatgpt.com/connector_platform_oauth_redirect');
  const [oauthScopes, setOauthScopes] = useState<string[]>(['quran:read', 'search:read', 'collections:read']);

  // Filters
  const [toolSearch, setToolSearch] = useState('');
  const [toolDomain, setToolDomain] = useState('all');
  const [auditOutcome, setAuditOutcome] = useState('all');
  const [auditQuery, setAuditQuery] = useState('');

  async function refresh(nextAuditOutcome = auditOutcome, nextAuditQuery = auditQuery) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (nextAuditOutcome !== 'all') qs.set('outcome', nextAuditOutcome);
      if (nextAuditQuery.trim()) qs.set('q', nextAuditQuery.trim());
      const res = await fetch(`/api/admin/mcp?${qs.toString()}`, { cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to refresh');
      setData(payload);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Refresh failed');
    } finally {
      setBusy(false);
    }
  }

  async function postAction(body: Record<string, unknown>) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Action failed');
      return payload;
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Action failed';
      setErrorMsg(msg);
      toast.error(msg);
      return null;
    } finally {
      setBusy(false);
    }
  }

  function copy(id: string, text: string) {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      toast.success(ar ? 'تم النسخ' : 'Copied');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    });
  }

  function toggleScope(list: string[], setList: (next: string[]) => void, scope: string) {
    if (list.includes(scope)) setList(list.filter((s) => s !== scope));
    else setList([...list, scope]);
  }

  async function handleCreateKey() {
    if (!keyLabel.trim()) {
      toast.error(ar ? 'أدخل اسماً للمفتاح' : 'Enter a label for the key');
      return;
    }
    const res = await postAction({
      action: 'create_api_key',
      label: keyLabel.trim(),
      tokenKind: keyKind,
      scopes: keyScopes,
      expiresInDays: Number(keyExpiry) || 90
    });
    if (!res?.credential) return;
    setKeyOpen(false);
    setKeyLabel('');
    setRevealed({
      title: ar ? 'احفظ سر المفتاح الآن' : 'Save your secret now',
      value: res.credential.secret,
      note: ar
        ? 'يُعرض هذا السر مرة واحدة فقط ولن يمكن استرجاعه لاحقاً.'
        : 'This secret is displayed only once and cannot be retrieved later.'
    });
    await refresh();
  }

  async function handleCreateOAuth() {
    if (!oauthName.trim()) {
      toast.error(ar ? 'أدخل اسم التطبيق' : 'Enter a client name');
      return;
    }
    const res = await postAction({
      action: 'create_oauth_client',
      clientName: oauthName.trim(),
      clientType: oauthType,
      redirectUris: oauthRedirects.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean),
      scopes: oauthScopes
    });
    if (!res?.client) return;
    setOauthOpen(false);
    setOauthName('');
    if (res.client.client_secret) {
      setRevealed({
        title: ar ? 'بيانات عميل OAuth السرية' : 'OAuth client secret',
        value: `CLIENT_ID=${res.client.client_id}\nCLIENT_SECRET=${res.client.client_secret}`,
        note: ar
          ? 'احفظ CLIENT_SECRET فوراً؛ يُخزَّن مشفراً بـ SHA-256 على الخادم.'
          : 'Save CLIENT_SECRET immediately; it is stored hashed server-side.'
      });
    } else {
      toast.success(ar ? `تم إنشاء العميل: ${res.client.client_id}` : `Created client: ${res.client.client_id}`);
    }
    await refresh();
  }

  async function handleToolToggle(tool: McpToolRow, field: 'enabled' | 'requiresConfirmation', value: boolean) {
    const prev = data.tools;
    setData({
      ...data,
      tools: data.tools.map((t) => (t.name === tool.name ? { ...t, [field]: value } : t))
    });
    const res = await postAction({
      action: 'update_tool_policy',
      toolName: tool.name,
      [field]: value
    });
    if (!res) {
      setData((curr) => ({ ...curr, tools: prev }));
      return;
    }
    toast.success(ar ? 'تم تحديث سياسة الأداة' : 'Tool policy updated');
  }

  const activeKeysCount = data.apiKeys.filter((k) => k.status === 'active').length;
  const activeClientsCount = data.oauthClients.filter((c) => c.status === 'active').length;
  const enabledToolsCount = data.tools.filter((t) => t.enabled).length;
  const pendingCount = data.confirmations.filter((c) => c.status === 'pending').length;

  const filteredTools = useMemo(() => {
    const needle = toolSearch.trim().toLowerCase();
    return data.tools.filter((t) => {
      if (toolDomain !== 'all' && t.domain !== toolDomain) return false;
      if (!needle) return true;
      return (
        t.name.toLowerCase().includes(needle) ||
        t.title.toLowerCase().includes(needle) ||
        t.titleAr.toLowerCase().includes(needle) ||
        t.requiredScope.toLowerCase().includes(needle)
      );
    });
  }, [data.tools, toolDomain, toolSearch]);

  const snippets = useMemo(() => {
    return [
      {
        id: 'claude',
        title: 'Claude Desktop / Claude Code',
        code: JSON.stringify(
          {
            mcpServers: {
              midad: {
                url: data.endpoint,
                headers: { Authorization: 'Bearer <YOUR_MIDAD_TOKEN>' }
              }
            }
          },
          null,
          2
        )
      },
      {
        id: 'chatgpt',
        title: 'ChatGPT Connector / OpenAI Apps SDK',
        code: JSON.stringify(
          {
            server_url: data.endpoint,
            authentication: 'OAuth 2.1 (PKCE + DCR / CIMD)',
            protected_resource_metadata: data.discovery.protectedResource,
            authorization_server_metadata: data.discovery.authorizationServer
          },
          null,
          2
        )
      },
      {
        id: 'codex',
        title: 'OpenAI Codex CLI (Remote or Stdio)',
        code: `# Remote Streamable HTTP\ncodex mcp add midad --url ${data.endpoint}\n\n# Local Stdio (apps/mcp)\nQKE_MCP_API_KEY=<YOUR_MIDAD_KEY> node apps/mcp/dist/cli.js --stdio`
      },
      {
        id: 'gemini',
        title: 'Gemini CLI / Generic MCP Client',
        code: JSON.stringify(
          {
            mcpServers: {
              midad: {
                httpUrl: data.endpoint,
                headers: { 'X-API-Key': '<YOUR_MIDAD_API_KEY>' }
              }
            }
          },
          null,
          2
        )
      }
    ];
  }, [data.discovery, data.endpoint]);

  return (
    <main className="container-shell min-w-0 space-y-6 overflow-x-hidden py-6">
      <PageHeader
        title={ar ? 'إدارة خادم MCP وتكاملات الذكاء الاصطناعي' : 'MCP Server & AI Governance Console'}
        description={
          ar
            ? 'إدارة مفاتيح API ورموز Bearer وعملاء OAuth 2.1 وسياسات الأدوات وسجل التدقيق وحزمة إضافة OpenAI.'
            : 'Manage API keys, Bearer tokens, OAuth 2.1 clients, tool policies, confirmations, audit logs, and OpenAI plugin skills.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={busy} className="gap-1.5">
              <RefreshCw className={busy ? 'size-3.5 animate-spin' : 'size-3.5'} />
              <span>{ar ? 'تحديث' : 'Refresh'}</span>
            </Button>
            <Button size="sm" onClick={() => setKeyOpen(true)} className="gap-1.5">
              <Plus className="size-3.5" />
              <span>{ar ? 'مفتاح جديد' : 'New key'}</span>
            </Button>
          </div>
        }
      />

      {errorMsg && <StatusAlert tone="error" title={errorMsg} />}

      <StatStrip
        items={[
          { label: ar ? 'المفاتيح والرموز النشطة' : 'Active keys & PATs', value: formatNumber(activeKeysCount) },
          { label: ar ? 'عملاء OAuth 2.1 النشطون' : 'Active OAuth clients', value: formatNumber(activeClientsCount) },
          {
            label: ar ? 'الأدوات المفعّلة' : 'Enabled tools',
            value: `${formatNumber(enabledToolsCount)} / ${formatNumber(data.tools.length)}`
          },
          { label: ar ? 'طلبات تأكيد معلقة' : 'Pending confirmations', value: formatNumber(pendingCount) }
        ]}
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0 space-y-4">
        <TabsList className="flex w-full flex-wrap justify-start gap-1 p-1 group-data-[orientation=horizontal]/tabs:!h-auto">
          <TabsTrigger className="flex-initial" value="overview">{ar ? 'الاتصال السريع' : 'Quick connect'}</TabsTrigger>
          <TabsTrigger className="flex-initial" value="keys">{ar ? 'المفاتيح والرموز' : 'API keys & PATs'}</TabsTrigger>
          <TabsTrigger className="flex-initial" value="oauth">{ar ? 'عملاء OAuth 2.1' : 'OAuth 2.1 clients'}</TabsTrigger>
          <TabsTrigger className="flex-initial" value="tools">{ar ? 'سجل الأدوات والسياسات' : 'Tools & policies'}</TabsTrigger>
          <TabsTrigger className="flex-initial" value="confirmations">
            {ar ? `التأكيدات (${formatNumber(pendingCount)})` : `Confirmations (${formatNumber(pendingCount)})`}
          </TabsTrigger>
          <TabsTrigger className="flex-initial" value="audit">{ar ? 'سجل التدقيق' : 'Audit log'}</TabsTrigger>
          <TabsTrigger className="flex-initial" value="sandbox">{ar ? 'منصة الاختبار التفاعلية' : 'Terminal sandbox'}</TabsTrigger>
          <TabsTrigger className="flex-initial" value="plugin">{ar ? 'الإضافة والمهارات' : 'Plugin & skills'}</TabsTrigger>
        </TabsList>

        {/* Overview & Quick Connect */}
        <TabsContent value="overview" className="min-w-0 space-y-4">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="text-base">{ar ? 'نقاط الاتصال والاكتشاف' : 'Endpoints & OAuth discovery'}</CardTitle>
              <CardDescription>
                {ar
                  ? `قاعدة البيانات: ${data.driver.toUpperCase()} · بروتوكول Streamable HTTP متوافق مع جميع العملاء.`
                  : `Database driver: ${data.driver.toUpperCase()} · Streamable HTTP transport ready for all MCP clients.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {[
                { id: 'ep', label: ar ? 'رابط خادم MCP' : 'MCP endpoint', value: data.endpoint },
                { id: 'pr', label: 'Protected Resource (RFC 9728)', value: data.discovery.protectedResource },
                { id: 'as', label: 'Authorization Server (RFC 8414)', value: data.discovery.authorizationServer },
                { id: 'reg', label: 'Dynamic Client Registration (RFC 7591)', value: data.discovery.register },
                { id: 'tok', label: 'Token Endpoint', value: data.discovery.token }
              ].map((row) => (
                <div
                  key={row.id}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-muted-foreground">{row.label}</div>
                    <div className="truncate font-mono text-xs text-foreground" dir="ltr">
                      {row.value}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => copy(row.id, row.value)} className="h-7 shrink-0 gap-1.5 px-2 text-xs">
                    {copiedId === row.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    <span>{ar ? 'نسخ' : 'Copy'}</span>
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            {snippets.map((s) => (
              <Card key={s.id} className="min-w-0">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="flex min-w-0 items-center gap-2 text-sm">
                      <Terminal className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{s.title}</span>
                    </CardTitle>
                    <Button variant="outline" size="sm" onClick={() => copy(s.id, s.code)} className="h-7 shrink-0 gap-1 px-2 text-xs">
                      {copiedId === s.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                      <span>{ar ? 'نسخ' : 'Copy'}</span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="min-w-0">
                  <pre className="max-h-48 max-w-full overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed" dir="ltr">
                    {s.code}
                  </pre>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* API Keys & Bearer PATs */}
        <TabsContent value="keys" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {ar
                ? 'أصدر مفاتيح API (رأس X-API-Key) أو رموز Bearer شخصية بنطاقات صلاحيات محددة.'
                : 'Issue scoped API keys (X-API-Key) or Bearer personal access tokens.'}
            </p>
            <Button size="sm" onClick={() => setKeyOpen(true)} className="gap-1.5">
              <KeyRound className="size-3.5" />
              <span>{ar ? 'إصدار مفتاح / رمز' : 'Issue key / token'}</span>
            </Button>
          </div>
          <Card className="min-w-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{ar ? 'الاسم' : 'Label'}</TableHead>
                  <TableHead>{ar ? 'النوع' : 'Kind'}</TableHead>
                  <TableHead>{ar ? 'البادئة' : 'Prefix'}</TableHead>
                  <TableHead>{ar ? 'النطاقات' : 'Scopes'}</TableHead>
                  <TableHead>{ar ? 'الحالة' : 'Status'}</TableHead>
                  <TableHead>{ar ? 'آخر استخدام' : 'Last used'}</TableHead>
                  <TableHead>{ar ? 'إجراء' : 'Actions'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.apiKeys.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                      {ar ? 'لا توجد مفاتيح مصدرة بعد.' : 'No API keys or tokens issued yet.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.apiKeys.map((k) => (
                    <TableRow key={k.id}>
                      <TableCell className="font-medium">{k.label}</TableCell>
                      <TableCell className="font-mono text-xs" dir="ltr">{k.token_kind}</TableCell>
                      <TableCell className="font-mono text-xs" dir="ltr">{k.key_prefix}</TableCell>
                      <TableCell className="max-w-[220px] truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                        {k.scopes.join(', ')}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(k.status)}>{k.status}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                        {k.last_used_at ? formatDateTimeUtc(k.last_used_at) : '—'}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          {k.status !== 'revoked' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              className="h-7 px-2 text-xs"
                              onClick={async () => {
                                const next = k.status === 'active' ? 'disabled' : 'active';
                                const ok = await postAction({ action: 'set_api_key_status', id: k.id, status: next });
                                if (ok) await refresh();
                              }}
                            >
                              {k.status === 'active' ? (ar ? 'تعطيل' : 'Disable') : ar ? 'تفعيل' : 'Enable'}
                            </Button>
                          )}
                          {k.status !== 'revoked' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              aria-label={ar ? `إلغاء ${k.label}` : `Revoke ${k.label}`}
                              className="h-7 px-2 text-xs text-destructive"
                              onClick={async () => {
                                const ok = await postAction({ action: 'set_api_key_status', id: k.id, status: 'revoked' });
                                if (ok) await refresh();
                              }}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* OAuth 2.1 Clients */}
        <TabsContent value="oauth" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {ar
                ? 'عملاء OAuth 2.1 المسجلون يدوياً أو عبر DCR / CIMD مع PKCE S256 وتدوير رموز التحديث.'
                : 'OAuth 2.1 clients registered manually or via DCR / CIMD with PKCE S256 and refresh rotation.'}
            </p>
            <Button size="sm" onClick={() => setOauthOpen(true)} className="gap-1.5">
              <Plus className="size-3.5" />
              <span>{ar ? 'عميل OAuth جديد' : 'New OAuth client'}</span>
            </Button>
          </div>
          <Card className="min-w-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{ar ? 'الاسم' : 'Client'}</TableHead>
                  <TableHead>{ar ? 'النوع / المصدر' : 'Type / Source'}</TableHead>
                  <TableHead>{ar ? 'النطاقات المسموحة' : 'Allowed scopes'}</TableHead>
                  <TableHead>{ar ? 'الحالة' : 'Status'}</TableHead>
                  <TableHead>{ar ? 'إجراءات' : 'Actions'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.oauthClients.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                      {ar ? 'لا يوجد عملاء OAuth مسجلون بعد.' : 'No OAuth 2.1 clients registered yet.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.oauthClients.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-medium">{c.client_name}</div>
                        <div className="font-mono text-[11px] text-muted-foreground" dir="ltr">{c.client_id}</div>
                      </TableCell>
                      <TableCell className="font-mono text-xs" dir="ltr">
                        {c.client_type} · {c.registration_source}
                      </TableCell>
                      <TableCell className="max-w-[240px] truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                        {c.allowed_scopes.join(', ')}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(c.status)}>{c.status}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {c.client_type === 'confidential' && c.status === 'active' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              className="h-7 px-2 text-xs"
                              onClick={async () => {
                                const res = await postAction({ action: 'rotate_oauth_secret', id: c.id });
                                if (res?.client_secret) {
                                  setRevealed({
                                    title: ar ? 'السر الجديد لعميل OAuth' : 'Rotated OAuth client secret',
                                    value: res.client_secret,
                                    note: ar ? 'احفظه الآن؛ لن يظهر مرة أخرى.' : 'Save it now; it will not be shown again.'
                                  });
                                }
                              }}
                            >
                              {ar ? 'تدوير السر' : 'Rotate secret'}
                            </Button>
                          )}
                          {c.status !== 'revoked' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              className="h-7 px-2 text-xs"
                              onClick={async () => {
                                const next = c.status === 'active' ? 'disabled' : 'active';
                                const ok = await postAction({ action: 'update_oauth_client', id: c.id, status: next });
                                if (ok) await refresh();
                              }}
                            >
                              {c.status === 'active' ? (ar ? 'تعطيل' : 'Disable') : ar ? 'تفعيل' : 'Enable'}
                            </Button>
                          )}
                          {c.status !== 'revoked' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              aria-label={ar ? `إلغاء ${c.client_name}` : `Revoke ${c.client_name}`}
                              className="h-7 px-2 text-xs text-destructive"
                              onClick={async () => {
                                const ok = await postAction({ action: 'update_oauth_client', id: c.id, status: 'revoked' });
                                if (ok) await refresh();
                              }}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Tool Registry & Policies */}
        <TabsContent value="tools" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={toolSearch}
              onChange={(e) => setToolSearch(e.target.value)}
              placeholder={ar ? 'ابحث باسم الأداة أو النطاق…' : 'Search tools or scopes…'}
              className="max-w-xs"
            />
            <Select value={toolDomain} onValueChange={setToolDomain}>
              <SelectTrigger className="w-[180px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{ar ? 'جميع المجالات' : 'All domains'}</SelectItem>
                {['quran', 'search', 'collections', 'morphology', 'bookmarks', 'imports', 'database', 'admin'].map((d) => (
                  <SelectItem key={d} value={d}>{d}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Card className="min-w-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{ar ? 'الأداة' : 'Tool'}</TableHead>
                  <TableHead>{ar ? 'المجال' : 'Domain'}</TableHead>
                  <TableHead>{ar ? 'النطاق المطلوب' : 'Required scope'}</TableHead>
                  <TableHead>{ar ? 'مفعّلة' : 'Enabled'}</TableHead>
                  <TableHead>{ar ? 'تتطلب تأكيداً' : 'Confirm'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTools.map((t) => (
                  <TableRow key={t.name}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Wrench className="size-3.5 shrink-0 text-muted-foreground" />
                        <div>
                          <div className="font-mono text-xs font-medium" dir="ltr">{t.name}</div>
                          <div className="text-[11px] text-muted-foreground">{ar ? t.titleAr : t.title}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{t.domain}</TableCell>
                    <TableCell className="font-mono text-[11px]" dir="ltr">{t.requiredScope}</TableCell>
                    <TableCell>
                      <Switch
                        checked={t.enabled}
                        onCheckedChange={(checked) => void handleToolToggle(t, 'enabled', checked)}
                        aria-label={`Toggle ${t.name}`}
                      />
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={t.requiresConfirmation}
                        onCheckedChange={(checked) => void handleToolToggle(t, 'requiresConfirmation', checked)}
                        aria-label={`Confirmation for ${t.name}`}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Pending Confirmations */}
        <TabsContent value="confirmations" className="space-y-3">
          {data.confirmations.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {ar ? 'لا توجد طلبات تأكيد حالياً.' : 'No confirmation challenges recorded.'}
              </CardContent>
            </Card>
          ) : (
            data.confirmations.map((c) => (
              <Card key={c.id}>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="font-mono text-sm" dir="ltr">{c.tool_name}</CardTitle>
                      <CardDescription>
                        {(c.actor_label || 'Agent')} · {c.client_name || 'MCP'} · {formatDateTimeUtc(c.created_at)}
                      </CardDescription>
                    </div>
                    <Badge variant={statusVariant(c.status)}>{c.status}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm">{c.preview.summary}</p>
                  <pre className="max-h-40 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px]" dir="ltr">
                    {JSON.stringify({ before: c.preview.before, after: c.preview.after, warnings: c.preview.warnings }, null, 2)}
                  </pre>
                  {c.status === 'pending' && (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={busy}
                        className="gap-1.5"
                        onClick={async () => {
                          const ok = await postAction({ action: 'resolve_confirmation', id: c.id, decision: 'approve' });
                          if (ok) {
                            toast.success(ar ? 'تم الاعتماد والتنفيذ' : 'Approved and executed');
                            await refresh();
                          }
                        }}
                      >
                        <CheckCircle2 className="size-3.5" />
                        <span>{ar ? 'اعتماد وتنفيذ' : 'Approve & execute'}</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        className="gap-1.5"
                        onClick={async () => {
                          const ok = await postAction({ action: 'resolve_confirmation', id: c.id, decision: 'cancel' });
                          if (ok) await refresh();
                        }}
                      >
                        <XCircle className="size-3.5" />
                        <span>{ar ? 'إلغاء' : 'Cancel'}</span>
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        {/* Audit Log */}
        <TabsContent value="audit" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder={ar ? 'بحث في السجل…' : 'Filter audit logs…'}
                className="w-56"
              />
              <Select value={auditOutcome} onValueChange={setAuditOutcome}>
                <SelectTrigger className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{ar ? 'كل النتائج' : 'All outcomes'}</SelectItem>
                  <SelectItem value="ok">ok</SelectItem>
                  <SelectItem value="dry_run">dry_run</SelectItem>
                  <SelectItem value="denied">denied</SelectItem>
                  <SelectItem value="error">error</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={() => void refresh(auditOutcome, auditQuery)}>
                {ar ? 'تطبيق' : 'Apply'}
              </Button>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => downloadJsonFile('midad-mcp-audit.json', data.audit.logs)}
            >
              <Download className="size-3.5" />
              <span>{ar ? 'تصدير JSON' : 'Export JSON'}</span>
            </Button>
          </div>
          <Card className="min-w-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{ar ? 'الوقت (UTC)' : 'Time (UTC)'}</TableHead>
                  <TableHead>{ar ? 'الفاعل / المصادقة' : 'Actor / Auth'}</TableHead>
                  <TableHead>{ar ? 'الأداة' : 'Tool'}</TableHead>
                  <TableHead>{ar ? 'النتيجة' : 'Outcome'}</TableHead>
                  <TableHead>{ar ? 'المدة' : 'Duration'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.audit.logs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                      {ar ? 'لا توجد أحداث تدقيق مسجلة بعد.' : 'No audit events recorded yet.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.audit.logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground" dir="ltr">
                        {formatDateTimeUtc(log.created_at)}
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-medium">{log.actor_label || '—'}</div>
                        <div className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                          {log.auth_method} · {log.client_name || '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs" dir="ltr">{log.tool_name}</div>
                        {log.error_message && (
                          <div className="max-w-[260px] truncate text-[11px] text-destructive">{log.error_message}</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(log.outcome)}>{log.outcome}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-[11px] tabular-nums" dir="ltr">
                        {log.duration_ms}ms
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Interactive Terminal Sandbox */}
        <TabsContent value="sandbox" className="min-w-0 space-y-4">
          <McpSandbox
            locale={locale}
            endpoint={data.endpoint}
            baseUrl={data.baseUrl}
            supportedScopes={data.supportedScopes}
            tools={data.tools}
            skills={data.pluginBundle.skills}
            onAfterAction={() => refresh()}
          />
        </TabsContent>

        {/* OpenAI Plugin & Skills */}
        <TabsContent value="plugin" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {ar
                ? `حزمة إضافة OpenAI / Codex متكاملة مع ملف البيان وإعدادات MCP و${formatNumber(data.pluginBundle.skills.length)} مهارات SKILL.md.`
                : `Complete OpenAI / Codex plugin bundle with manifest, mcp.json, and ${data.pluginBundle.skills.length} SKILL.md guides.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => downloadJsonFile('midad-openai-plugin-bundle.json', data.pluginBundle)}
              >
                <Download className="size-3.5" />
                <span>{ar ? 'تنزيل JSON كامل' : 'Download JSON bundle'}</span>
              </Button>
              <Button
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  window.location.href = '/api/admin/mcp/bundle';
                }}
              >
                <Download className="size-3.5" />
                <span>{ar ? 'تنزيل كأرشيف ZIP' : 'Download ZIP archive'}</span>
              </Button>
            </div>
          </div>
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">plugin.json</CardTitle>
              </CardHeader>
              <CardContent className="min-w-0">
                <pre className="max-h-56 max-w-full overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px]" dir="ltr">
                  {JSON.stringify(data.pluginBundle.manifest, null, 2)}
                </pre>
              </CardContent>
            </Card>
            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">mcp.json</CardTitle>
              </CardHeader>
              <CardContent className="min-w-0">
                <pre className="max-h-56 max-w-full overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px]" dir="ltr">
                  {JSON.stringify(data.pluginBundle.mcpConfig, null, 2)}
                </pre>
              </CardContent>
            </Card>
          </div>
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            {data.pluginBundle.skills.map((skill) => (
              <Card key={skill.path} className="min-w-0">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-sm">{ar ? skill.titleAr : skill.titleEn}</CardTitle>
                      <CardDescription className="text-xs">{skill.description}</CardDescription>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0 gap-1 px-2 text-xs"
                      onClick={() => downloadTextFile(skill.path.split('/').slice(-2).join('-'), skill.content)}
                    >
                      <Download className="size-3" />
                      <span>SKILL.md</span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="min-w-0">
                  <pre className="max-h-44 max-w-full overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px]" dir="ltr">
                    {skill.content}
                  </pre>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Create API Key Dialog */}
      <Dialog open={keyOpen} onOpenChange={setKeyOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{ar ? 'إصدار مفتاح API أو رمز Bearer جديد' : 'Issue new API key or Bearer token'}</DialogTitle>
            <DialogDescription>
              {ar ? 'حدد اسم العميل ونطاقات الصلاحية المسموح بها.' : 'Choose a descriptive label and least-privilege scopes.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>{ar ? 'الاسم' : 'Label'}</Label>
              <Input value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} placeholder="Claude Code Agent" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{ar ? 'النوع' : 'Kind'}</Label>
                <Select value={keyKind} onValueChange={(v) => setKeyKind(v as 'api_key' | 'bearer_pat')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="api_key">API Key (midad_sk_)</SelectItem>
                    <SelectItem value="bearer_pat">Bearer PAT (midad_pat_)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{ar ? 'الصلاحية (أيام)' : 'Expiry (days)'}</Label>
                <Input type="number" min={1} max={3650} value={keyExpiry} onChange={(e) => setKeyExpiry(e.target.value)} />
              </div>
            </div>
            <Separator />
            <div className="space-y-2">
              <Label>{ar ? 'النطاقات (Scopes)' : 'Scopes'}</Label>
              <div className="grid max-h-48 grid-cols-2 gap-2 overflow-auto rounded-md border border-border p-2.5">
                {data.supportedScopes.map((scope) => (
                  <label key={scope} className="flex cursor-pointer items-center gap-2 text-xs">
                    <Checkbox
                      checked={keyScopes.includes(scope)}
                      onCheckedChange={() => toggleScope(keyScopes, setKeyScopes, scope)}
                    />
                    <span className="font-mono" dir="ltr">{scope}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKeyOpen(false)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
            <Button onClick={() => void handleCreateKey()} disabled={busy}>{ar ? 'إنشاء' : 'Create'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create OAuth Client Dialog */}
      <Dialog open={oauthOpen} onOpenChange={setOauthOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{ar ? 'تسجيل عميل OAuth 2.1 جديد' : 'Register OAuth 2.1 client'}</DialogTitle>
            <DialogDescription>
              {ar ? 'يدعم ChatGPT وClaude وCodex وعملاء PKCE S256.' : 'Supports ChatGPT, Claude, Codex, and PKCE S256 clients.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{ar ? 'اسم العميل' : 'Client name'}</Label>
                <Input value={oauthName} onChange={(e) => setOauthName(e.target.value)} placeholder="ChatGPT Connector" />
              </div>
              <div className="space-y-1.5">
                <Label>{ar ? 'النوع' : 'Client type'}</Label>
                <Select value={oauthType} onValueChange={(v) => setOauthType(v as 'public' | 'confidential')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="public">Public (PKCE)</SelectItem>
                    <SelectItem value="confidential">Confidential (Secret + PKCE)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{ar ? 'روابط الإرجاع المسموحة (رابط بكل سطر)' : 'Allowed redirect URIs (one per line)'}</Label>
              <Textarea value={oauthRedirects} onChange={(e) => setOauthRedirects(e.target.value)} rows={3} dir="ltr" />
            </div>
            <div className="space-y-2">
              <Label>{ar ? 'النطاقات المسموحة' : 'Allowed scopes'}</Label>
              <div className="grid max-h-44 grid-cols-2 gap-2 overflow-auto rounded-md border border-border p-2.5">
                {data.supportedScopes.map((scope) => (
                  <label key={scope} className="flex cursor-pointer items-center gap-2 text-xs">
                    <Checkbox
                      checked={oauthScopes.includes(scope)}
                      onCheckedChange={() => toggleScope(oauthScopes, setOauthScopes, scope)}
                    />
                    <span className="font-mono" dir="ltr">{scope}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOauthOpen(false)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
            <Button onClick={() => void handleCreateOAuth()} disabled={busy}>{ar ? 'تسجيل' : 'Register'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* One-time secret reveal Dialog */}
      <Dialog open={Boolean(revealed)} onOpenChange={(open) => { if (!open) setRevealed(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              <span>{revealed?.title}</span>
            </DialogTitle>
            <DialogDescription>{revealed?.note}</DialogDescription>
          </DialogHeader>
          <pre className="overflow-auto rounded-md border border-border bg-muted/50 p-3 font-mono text-xs" dir="ltr">
            {revealed?.value}
          </pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => revealed && copy('revealed', revealed.value)} className="gap-1.5">
              <Copy className="size-3.5" />
              <span>{ar ? 'نسخ السر' : 'Copy secret'}</span>
            </Button>
            <Button onClick={() => setRevealed(null)}>{ar ? 'تم الحفظ' : 'Done'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
