'use client';

import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  KeyRound,
  Play,
  ShieldAlert,
  Sparkles,
  Terminal
} from 'lucide-react';
import { toast } from 'sonner';
import type { McpToolRow } from '@/components/admin/mcp-workbench';
import { StatusAlert } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

interface SandboxSkill {
  path: string;
  titleAr: string;
  titleEn: string;
  description: string;
  content: string;
}

interface SandboxPreset {
  id: string;
  label: string;
  toolName: string;
  args: Record<string, unknown>;
}

const SANDBOX_PRESETS: SandboxPreset[] = [
  {
    id: 'ayah_1_1',
    label: 'quran_get_ayah (1:1)',
    toolName: 'quran_get_ayah',
    args: { surah: 1, ayah: 1 }
  },
  {
    id: 'search_rahman',
    label: 'search_verses ("الرحمن")',
    toolName: 'search_verses',
    args: { query: 'الرحمن', limit: 5 }
  },
  {
    id: 'collections_list',
    label: 'collections_list',
    toolName: 'collections_list',
    args: { status: 'published', limit: 10 }
  },
  {
    id: 'db_overview',
    label: 'db_overview',
    toolName: 'db_overview',
    args: {}
  },
  {
    id: 'db_query',
    label: 'db_query_readonly',
    toolName: 'db_query_readonly',
    args: { sql: 'SELECT surah_number, ayah_number, text_original FROM quran_verses ORDER BY surah_number, ayah_number LIMIT 5' }
  },
  {
    id: 'mcp_status',
    label: 'mcp_status',
    toolName: 'mcp_status',
    args: {}
  }
];

function hydrateSkybridgeHtml(rawHtml: string, toolOutput: unknown, theme: 'light' | 'dark' = 'light'): string {
  const safePayload = JSON.stringify({
    theme,
    toolOutput: toolOutput ?? {}
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/<\/script/gi, '<\\/script');

  const bridgeScript = `<script>
(function () {
  var cfg = ${safePayload};
  window.openai = Object.assign({}, window.openai || {}, {
    theme: cfg.theme,
    toolOutput: cfg.toolOutput,
    callTool: function (name, args) {
      window.parent && window.parent.postMessage({ type: 'midad-sandbox-call-tool', name: name, args: args || {} }, '*');
      return Promise.resolve({ queued: true, name: name });
    },
    sendFollowUpMessage: function (msg) {
      window.parent && window.parent.postMessage({ type: 'midad-sandbox-followup', prompt: msg && msg.prompt }, '*');
    }
  });
})();
</script>`;

  if (rawHtml.includes('</head>')) {
    return rawHtml.replace('</head>', `${bridgeScript}\n</head>`);
  }
  return `${bridgeScript}\n${rawHtml}`;
}

export function McpSandbox({
  locale,
  endpoint,
  baseUrl,
  tools,
  skills,
  supportedScopes,
  onAfterAction
}: {
  locale: string;
  endpoint: string;
  baseUrl: string;
  tools: McpToolRow[];
  skills: SandboxSkill[];
  supportedScopes: string[];
  onAfterAction?: () => Promise<void> | void;
}) {
  const ar = locale === 'ar';
  const [sandboxTab, setSandboxTab] = useState('tools');
  const [busy, setBusy] = useState(false);

  // Tools RPC state
  const [selectedTool, setSelectedTool] = useState(tools[0]?.name ?? 'quran_get_ayah');
  const [argsJson, setArgsJson] = useState('{\n  "surah": 1,\n  "ayah": 1\n}');
  const [scopeOverride, setScopeOverride] = useState('all');
  const [rpcOutput, setRpcOutput] = useState<Record<string, unknown> | null>(null);
  const [widgetHtml, setWidgetHtml] = useState<string | null>(null);
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedPkce, setCopiedPkce] = useState(false);

  // Token / OAuth tester state
  const [dcrClientName, setDcrClientName] = useState('Sandbox Test Agent');
  const [dcrRedirectUri, setDcrRedirectUri] = useState(`${baseUrl}/oauth/callback-test`);
  const [dcrScope, setDcrScope] = useState('quran:read search:read collections:read');
  const [oauthOutput, setOauthOutput] = useState<Record<string, unknown> | null>(null);
  const [introspectToken, setIntrospectToken] = useState('');
  const [pkcePair, setPkcePair] = useState<{ verifier: string; challenge: string } | null>(null);

  // Skill / prompt tester state
  const [selectedSkillPath, setSelectedSkillPath] = useState(skills[0]?.path ?? '');
  const [selectedPrompt, setSelectedPrompt] = useState('research_ayah');
  const [promptArgsJson, setPromptArgsJson] = useState('{\n  "surah": "1",\n  "ayah": "1"\n}');
  const [skillOutput, setSkillOutput] = useState<Record<string, unknown> | null>(null);

  const activeToolMeta = useMemo(() => tools.find((t) => t.name === selectedTool), [tools, selectedTool]);
  const activeSkill = useMemo(
    () => skills.find((s) => s.path === selectedSkillPath) ?? skills[0],
    [skills, selectedSkillPath]
  );

  const hydratedWidgetDoc = useMemo(() => {
    if (!widgetHtml) return null;
    const rpcRes = (rpcOutput?.result ?? {}) as Record<string, unknown>;
    const toolOutput = rpcRes.structuredContent ?? {};
    return hydrateSkybridgeHtml(widgetHtml, toolOutput, 'light');
  }, [widgetHtml, rpcOutput]);

  async function callSandboxRpc(method: string, params: Record<string, unknown>, extraScopes?: string[]) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sandbox_rpc',
          method,
          params,
          ...(extraScopes ? { scopeOverride: extraScopes } : {})
        })
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Sandbox RPC failed');
      setRpcOutput(payload.rpc ?? null);
      setWidgetHtml(typeof payload.widgetHtml === 'string' ? payload.widgetHtml : null);
      const sc = payload.rpc?.result?.structuredContent as Record<string, unknown> | undefined;
      if (sc?.confirmationRequired === true && typeof sc.confirmationToken === 'string') {
        setPendingToken(sc.confirmationToken);
      } else {
        setPendingToken(null);
      }
      if (onAfterAction) await onAfterAction();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Sandbox RPC failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunTool(confirmationToken?: string) {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = argsJson.trim() ? (JSON.parse(argsJson) as Record<string, unknown>) : {};
    } catch {
      toast.error(ar ? 'صيغة JSON للمدخلات غير صالحة' : 'Invalid JSON arguments');
      return;
    }
    if (confirmationToken) {
      parsedArgs = { ...parsedArgs, confirmationToken };
    }
    const scopes = scopeOverride === 'all' ? undefined : [scopeOverride];
    await callSandboxRpc('tools/call', { name: selectedTool, arguments: parsedArgs }, scopes);
  }

  async function generatePkce() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const verifier = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    setPkcePair({ verifier, challenge });
  }

  async function runDcrRegistrationTest() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: dcrClientName.trim() || 'Sandbox Test Agent',
          redirect_uris: [dcrRedirectUri.trim()],
          token_endpoint_auth_method: 'none',
          scope: dcrScope.trim()
        })
      });
      const data = await res.json();
      setOauthOutput({ endpoint: 'POST /oauth/register', status: res.status, body: data });
      if (res.ok && onAfterAction) await onAfterAction();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'DCR failed');
    } finally {
      setBusy(false);
    }
  }

  async function runIntrospectTest() {
    if (!introspectToken.trim()) {
      toast.error(ar ? 'أدخل رمزاً لفحصه' : 'Enter a token to introspect');
      return;
    }
    setBusy(true);
    try {
      const body = new URLSearchParams({ token: introspectToken.trim() });
      const res = await fetch('/oauth/introspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
      });
      const data = await res.json();
      setOauthOutput({ endpoint: 'POST /oauth/introspect', status: res.status, body: data });
    } finally {
      setBusy(false);
    }
  }

  async function handleRunPrompt() {
    let parsed: Record<string, string> = {};
    try {
      parsed = promptArgsJson.trim() ? (JSON.parse(promptArgsJson) as Record<string, string>) : {};
    } catch {
      toast.error(ar ? 'صيغة JSON غير صالحة' : 'Invalid JSON arguments');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sandbox_rpc',
          method: 'prompts/get',
          params: { name: selectedPrompt, arguments: parsed }
        })
      });
      const payload = await res.json();
      setSkillOutput(payload.rpc ?? payload);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      {errorMsg && <StatusAlert tone="error" title={errorMsg} />}

      <Tabs value={sandboxTab} onValueChange={setSandboxTab} className="min-w-0 space-y-4">
        <TabsList className="flex w-full flex-wrap justify-start gap-1 p-1 group-data-[orientation=horizontal]/tabs:!h-auto">
          <TabsTrigger className="flex-initial" value="tools">
            {ar ? 'مختبر الأدوات ومعاينة الواجهات' : 'Tool Runner & Skybridge'}
          </TabsTrigger>
          <TabsTrigger className="flex-initial" value="tokens">
            {ar ? 'اختبار OAuth 2.1 وDCR' : 'OAuth 2.1 & Token Exchange'}
          </TabsTrigger>
          <TabsTrigger className="flex-initial" value="skills">
            {ar ? 'مهارات الوكلاء والأوامر' : 'Agent Skills & Prompts'}
          </TabsTrigger>
        </TabsList>

        {/* Sub-tab 1: Tool invocation + Skybridge preview */}
        <TabsContent value="tools" className="min-w-0 space-y-4">
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Terminal className="size-4 text-muted-foreground" />
                  <span>{ar ? 'مستكشف JSON-RPC للأدوات' : 'Interactive JSON-RPC Invoker'}</span>
                </CardTitle>
                <CardDescription>
                  {ar
                    ? `ينفّذ الطلبات مباشرة عبر ${endpoint} بصلاحيات الجلسة الحالية ويسجّلها في التدقيق.`
                    : `Executes live MCP JSON-RPC calls against ${endpoint} with full audit logging.`}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {SANDBOX_PRESETS.map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 font-mono text-[11px]"
                      onClick={() => {
                        setSelectedTool(preset.toolName);
                        setArgsJson(JSON.stringify(preset.args, null, 2));
                        setPendingToken(null);
                      }}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>{ar ? 'الأداة (tools/call)' : 'Tool (tools/call)'}</Label>
                    <Select value={selectedTool} onValueChange={setSelectedTool}>
                      <SelectTrigger className="font-mono text-xs" dir="ltr">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {tools.map((t) => (
                          <SelectItem key={t.name} value={t.name} className="font-mono text-xs">
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>{ar ? 'محاكاة نطاق الصلاحية' : 'Scope simulation'}</Label>
                    <Select value={scopeOverride} onValueChange={setScopeOverride}>
                      <SelectTrigger className="font-mono text-xs" dir="ltr">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{ar ? 'كامل صلاحياتي' : 'All my permissions'}</SelectItem>
                        {supportedScopes.map((s) => (
                          <SelectItem key={s} value={s} className="font-mono text-xs">
                            Only: {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {activeToolMeta && (
                  <p className="text-xs text-muted-foreground">
                    {ar ? activeToolMeta.titleAr : activeToolMeta.title} ·{' '}
                    <span className="font-mono">{activeToolMeta.requiredScope}</span>
                    {activeToolMeta.requiresConfirmation && (ar ? ' · تأكيد مزدوج' : ' · Two-step confirmation')}
                  </p>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="mcp-sandbox-args">{ar ? 'معاملات JSON' : 'Arguments JSON'}</Label>
                  <Textarea
                    id="mcp-sandbox-args"
                    value={argsJson}
                    onChange={(e) => setArgsJson(e.target.value)}
                    rows={6}
                    dir="ltr"
                    className="font-mono text-xs"
                  />
                </div>

                {pendingToken && (
                  <StatusAlert
                    tone="info"
                    icon={<ShieldAlert className="size-4 text-amber-600" />}
                    title={ar ? 'مطلوب تأكيد مزدوج لإتمام التنفيذ' : 'Two-step confirmation required'}
                  >
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="break-all font-mono text-[11px]" dir="ltr">{pendingToken}</span>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleRunTool(pendingToken)}
                        className="h-7 gap-1 text-xs"
                      >
                        <Play className="size-3" />
                        <span>{ar ? 'إعادة التنفيذ بالتأكيد' : 'Confirm & execute'}</span>
                      </Button>
                    </div>
                  </StatusAlert>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void handleRunTool()} disabled={busy} className="gap-1.5">
                    <Play className="size-3.5" />
                    <span>{ar ? 'تشغيل الأداة' : 'Run tools/call'}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void callSandboxRpc('tools/list', {})}
                  >
                    tools/list
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void callSandboxRpc('resources/list', {})}
                  >
                    resources/list
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void callSandboxRpc('prompts/list', {})}
                  >
                    prompts/list
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="min-w-0 space-y-4">
              {hydratedWidgetDoc && (
                <Card className="min-w-0 overflow-hidden">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <Eye className="size-4 text-primary" />
                        <span>{ar ? 'معاينة واجهة Apps SDK المعزولة' : 'Isolated Skybridge Widget Preview'}</span>
                      </CardTitle>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        text/html+skybridge
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <iframe
                      title="Midad Skybridge Widget Preview"
                      sandbox="allow-scripts"
                      srcDoc={hydratedWidgetDoc}
                      className="h-64 w-full rounded-md border border-border bg-background"
                    />
                  </CardContent>
                </Card>
              )}

              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{ar ? 'استجابة JSON-RPC' : 'JSON-RPC Response'}</CardTitle>
                </CardHeader>
                <CardContent className="min-w-0">
                  <pre className="max-h-80 max-w-full overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px]" dir="ltr">
                    {rpcOutput
                      ? JSON.stringify(rpcOutput, null, 2)
                      : '// Execute a tool or protocol method to inspect the live response.'}
                  </pre>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* Sub-tab 2: OAuth 2.1 DCR & PKCE token exchange tester */}
        <TabsContent value="tokens" className="min-w-0 space-y-4">
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="size-4 text-muted-foreground" />
                  <span>{ar ? 'التسجيل الديناميكي (RFC 7591) وPKCE' : 'Dynamic Client Registration & PKCE Tester'}</span>
                </CardTitle>
                <CardDescription>
                  {ar
                    ? 'اختبر تسجيل عميل OAuth 2.1 ديناميكياً وتوليد تحدي PKCE S256 وفتح شاشة التفويض.'
                    : 'Test RFC 7591 dynamic client registration, generate PKCE S256 pairs, and inspect tokens.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label>{ar ? 'اسم العميل' : 'Client name'}</Label>
                  <Input value={dcrClientName} onChange={(e) => setDcrClientName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Redirect URI</Label>
                  <Input value={dcrRedirectUri} onChange={(e) => setDcrRedirectUri(e.target.value)} dir="ltr" />
                </div>
                <div className="space-y-1.5">
                  <Label>Scopes</Label>
                  <Input value={dcrScope} onChange={(e) => setDcrScope(e.target.value)} dir="ltr" className="font-mono text-xs" />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="button" onClick={() => void runDcrRegistrationTest()} disabled={busy} size="sm">
                    {ar ? 'تسجيل عميل DCR تجريبي' : 'POST /oauth/register'}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => void generatePkce()}>
                    {ar ? 'توليد PKCE S256' : 'Generate PKCE S256'}
                  </Button>
                </div>

                {pkcePair && (
                  <div className="space-y-1 rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px]" dir="ltr">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">PKCE S256 Pair</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => {
                          void navigator.clipboard.writeText(JSON.stringify(pkcePair, null, 2));
                          setCopiedPkce(true);
                          setTimeout(() => setCopiedPkce(false), 1500);
                        }}
                      >
                        {copiedPkce ? <Check className="size-3" /> : <Copy className="size-3" />}
                      </Button>
                    </div>
                    <div className="break-all text-muted-foreground">verifier: {pkcePair.verifier}</div>
                    <div className="break-all text-foreground">challenge: {pkcePair.challenge}</div>
                  </div>
                )}

                <div className="space-y-1.5 border-t border-border pt-3">
                  <Label>{ar ? 'فحص رمز OAuth (Introspect)' : 'Introspect OAuth token (RFC 7662)'}</Label>
                  <div className="flex gap-2">
                    <Input
                      value={introspectToken}
                      onChange={(e) => setIntrospectToken(e.target.value)}
                      placeholder="midad_at_..."
                      dir="ltr"
                      className="font-mono text-xs"
                    />
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void runIntrospectTest()}>
                      {ar ? 'فحص' : 'Introspect'}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{ar ? 'نتيجة اختبار OAuth 2.1' : 'OAuth 2.1 Endpoint Result'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px]" dir="ltr">
                  {oauthOutput
                    ? JSON.stringify(oauthOutput, null, 2)
                    : '// Run DCR registration or token introspection to view live server output.'}
                </pre>
                {typeof (oauthOutput?.body as Record<string, unknown> | undefined)?.client_id === 'string' && pkcePair && (
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href={`/oauth/authorize?response_type=code&client_id=${encodeURIComponent(
                        String((oauthOutput!.body as Record<string, unknown>).client_id)
                      )}&redirect_uri=${encodeURIComponent(dcrRedirectUri)}&scope=${encodeURIComponent(
                        dcrScope
                      )}&code_challenge=${encodeURIComponent(pkcePair.challenge)}&code_challenge_method=S256&state=sandbox`}
                    >
                      {ar ? 'فتح شاشة الموافقة /oauth/authorize' : 'Open OAuth consent page'}
                    </a>
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Sub-tab 3: Agent Skills & MCP Prompts Tester */}
        <TabsContent value="skills" className="min-w-0 space-y-4">
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="size-4 text-muted-foreground" />
                  <span>{ar ? 'معاينة مهارات الوكلاء (SKILL.md)' : 'Inspect Agent Skills'}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Select value={selectedSkillPath} onValueChange={setSelectedSkillPath}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {skills.map((s) => (
                      <SelectItem key={s.path} value={s.path}>
                        {ar ? s.titleAr : s.titleEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {activeSkill && (
                  <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px]" dir="ltr">
                    {activeSkill.content}
                  </pre>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <BookOpen className="size-4 text-muted-foreground" />
                  <span>{ar ? 'اختبار قوالب prompts/get' : 'Test MCP Prompts (prompts/get)'}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Select value={selectedPrompt} onValueChange={setSelectedPrompt}>
                  <SelectTrigger className="font-mono text-xs" dir="ltr">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="research_ayah">research_ayah</SelectItem>
                    <SelectItem value="analyze_pattern_collection">analyze_pattern_collection</SelectItem>
                    <SelectItem value="review_morphology_entry">review_morphology_entry</SelectItem>
                    <SelectItem value="admin_governance_checklist">admin_governance_checklist</SelectItem>
                    <SelectItem value="database_health_audit">database_health_audit</SelectItem>
                  </SelectContent>
                </Select>
                <Textarea
                  value={promptArgsJson}
                  onChange={(e) => setPromptArgsJson(e.target.value)}
                  rows={3}
                  dir="ltr"
                  className="font-mono text-xs"
                />
                <Button size="sm" disabled={busy} onClick={() => void handleRunPrompt()} className="gap-1.5">
                  <Play className="size-3.5" />
                  <span>{ar ? 'تشغيل prompts/get' : 'Resolve prompt'}</span>
                </Button>
                <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px]" dir="ltr">
                  {skillOutput
                    ? JSON.stringify(skillOutput, null, 2)
                    : '// Click "Resolve prompt" to inspect generated LLM prompt messages.'}
                </pre>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
