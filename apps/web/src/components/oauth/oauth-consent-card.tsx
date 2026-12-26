'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Globe, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { StatusAlert } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

export interface ConsentScopeOption {
  scope: string;
  labelAr: string;
  labelEn: string;
  admin: boolean;
}

export function OAuthConsentCard({
  locale,
  clientName,
  clientId,
  registrationSource,
  redirectHost,
  userEmail,
  scopeOptions,
  csrfToken,
  hiddenFields
}: {
  locale: 'ar' | 'en';
  clientName: string;
  clientId: string;
  registrationSource: 'admin' | 'dcr' | 'cimd';
  redirectHost: string;
  userEmail: string;
  scopeOptions: ConsentScopeOption[];
  csrfToken: string;
  hiddenFields: {
    client_id: string;
    redirect_uri: string;
    state: string;
    resource: string;
    code_challenge: string;
    code_challenge_method: string;
  };
}) {
  const ar = locale === 'ar';
  const [selectedScopes, setSelectedScopes] = useState<string[]>(scopeOptions.map((s) => s.scope));

  const hasAdminScopes = useMemo(
    () => scopeOptions.some((s) => selectedScopes.includes(s.scope) && s.admin),
    [scopeOptions, selectedScopes]
  );

  function toggleScope(scope: string) {
    setSelectedScopes((prev) => {
      if (prev.includes(scope)) {
        if (prev.length === 1) return prev; // Keep at least 1 scope selected
        return prev.filter((item) => item !== scope);
      }
      return [...prev, scope];
    });
  }

  return (
    <main className="container-shell flex min-h-[calc(100vh-140px)] items-center justify-center py-10">
      <Card className="w-full max-w-xl">
        <CardHeader className="space-y-2 border-b border-border pb-4">
          <div className="flex items-center gap-2 text-xs font-medium text-primary">
            <ShieldCheck className="size-4" />
            <span>{ar ? 'تفويض OAuth 2.1 + PKCE S256' : 'OAuth 2.1 + PKCE S256 Authorization'}</span>
          </div>
          <CardTitle className="text-xl">
            {ar ? `طلب اتصال من "${clientName}"` : `Authorize "${clientName}"`}
          </CardTitle>
          <CardDescription>
            {ar
              ? 'راجع الصلاحيات المطلوبة واختر النطاقات التي تسمح للتطبيق بالوصول إليها بالنيابة عنك.'
              : 'Review the requested capabilities and choose the exact scopes this application may access on your behalf.'}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          {registrationSource !== 'admin' && (
            <StatusAlert
              tone="info"
              icon={<Globe className="size-4 text-amber-600" />}
              title={
                ar
                  ? `عميل مسجّل ديناميكياً (${registrationSource.toUpperCase()})`
                  : `Dynamically registered client (${registrationSource.toUpperCase()})`
              }
            >
              {ar
                ? 'تم تسجيل هذا العميل آلياً عبر RFC 7591 / CIMD. تأكد من موثوقية وجهة الإرجاع قبل الموافقة.'
                : 'This client was registered dynamically via RFC 7591 / CIMD. Verify the redirect destination below before authorizing.'}
            </StatusAlert>
          )}

          {hasAdminScopes && (
            <StatusAlert
              tone="error"
              icon={<AlertTriangle className="size-4" />}
              title={
                ar
                  ? 'تحذير أمني: تتضمن الصلاحيات المحددة أدوات إدارية حساسة'
                  : 'Security notice: sensitive administrative scopes selected'
              }
            >
              {ar
                ? 'تتيح الصلاحيات الإدارية إدارة المفاتيح أو المستخدمين أو قاعدة البيانات. ألغِ تحديد أي نطاق غير ضروري.'
                : 'Administrative scopes allow managing users, credentials, or database records. Uncheck any scope this client does not need.'}
            </StatusAlert>
          )}

          <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium text-muted-foreground">{ar ? 'الحساب المفوِّض:' : 'Signed-in account:'}</span>
              <span className="break-all font-mono text-foreground" dir="ltr">{userEmail}</span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium text-muted-foreground">{ar ? 'معرّف العميل:' : 'Client ID:'}</span>
              <span className="break-all font-mono text-foreground" dir="ltr">{clientId}</span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium text-muted-foreground">{ar ? 'وجهة الإرجاع:' : 'Redirect destination:'}</span>
              <span className="break-all font-mono text-foreground" dir="ltr">{redirectHost}</span>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold">
              {ar
                ? `اختر النطاقات المسموحة (${selectedScopes.length} / ${scopeOptions.length})`
                : `Select granted scopes (${selectedScopes.length} / ${scopeOptions.length})`}
            </Label>
            <div className="max-h-72 space-y-2 overflow-auto rounded-md border border-border p-2.5">
              {scopeOptions.map((opt) => {
                const checked = selectedScopes.includes(opt.scope);
                return (
                  <label
                    key={opt.scope}
                    className="flex cursor-pointer items-start gap-2.5 rounded-md border border-transparent p-2 transition-colors hover:border-border hover:bg-muted/40"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleScope(opt.scope)}
                      aria-label={opt.scope}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-primary" dir="ltr">
                          {opt.scope}
                        </span>
                        {opt.admin && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-destructive">
                            <Lock className="size-3" />
                            <span>{ar ? 'إداري' : 'Admin'}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{ar ? opt.labelAr : opt.labelEn}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <form method="POST" action="/oauth/authorize" className="space-y-3 pt-2">
            <input type="hidden" name="csrf_token" value={csrfToken} />
            <input type="hidden" name="client_id" value={hiddenFields.client_id} />
            <input type="hidden" name="redirect_uri" value={hiddenFields.redirect_uri} />
            <input type="hidden" name="scope" value={selectedScopes.join(' ')} />
            <input type="hidden" name="state" value={hiddenFields.state} />
            <input type="hidden" name="resource" value={hiddenFields.resource} />
            <input type="hidden" name="code_challenge" value={hiddenFields.code_challenge} />
            <input type="hidden" name="code_challenge_method" value={hiddenFields.code_challenge_method} />

            <div className="flex flex-wrap gap-2">
              <Button type="submit" name="decision" value="allow" className="flex-1 gap-1.5">
                <CheckCircle2 className="size-4" />
                <span>{ar ? 'موافقة ومنح الصلاحية' : 'Authorize selected scopes'}</span>
              </Button>
              <Button type="submit" name="decision" value="deny" variant="outline" className="flex-1 gap-1.5">
                <XCircle className="size-4" />
                <span>{ar ? 'رفض الطلب' : 'Deny'}</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
