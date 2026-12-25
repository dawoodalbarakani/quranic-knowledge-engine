import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import {
  ALL_MCP_SCOPES,
  ALL_MCP_TOOLS,
  buildDownloadablePluginBundle,
  getPublicBaseUrl,
  getToolPolicies,
  listApiKeys,
  listConfirmations,
  listOAuthClients,
  queryAuditLogs,
  type McpDb
} from '@qke/mcp';
import { McpWorkbench, type McpAdminSnapshot } from '@/components/admin/mcp-workbench';
import { AccessDeniedCard, StatusAlert } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { canManageMcp } from '@/lib/qke-mcp-access';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function AdminMcpPage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  const currentUser = await getCurrentUser();
  if (!currentUser) redirect(`/${locale}/review/morphology/login`);

  if (!canManageMcp(currentUser.permissions)) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية إدارة خادم MCP مطلوبة' : 'MCP administration permission required'}
        description={
          ar
            ? 'هذه الصفحة مخصصة للمديرين المخوّلين بإدارة مفاتيح MCP وعملاء OAuth وسياسات الأدوات وسجل التدقيق.'
            : 'This console is restricted to administrators authorized to manage MCP credentials, OAuth clients, tool policies, and audit logs.'
        }
      />
    );
  }

  let initialData: McpAdminSnapshot;
  try {
    const db = getDb() as unknown as McpDb;
    const baseUrl = getPublicBaseUrl();
    const [apiKeys, oauthClients, policies, confirmations, audit] = await Promise.all([
      listApiKeys(db),
      listOAuthClients(db),
      getToolPolicies(db),
      listConfirmations(db, { status: 'all', limit: 60 }),
      queryAuditLogs(db, { limit: 80 })
    ]);

    initialData = {
      endpoint: `${baseUrl}/mcp`,
      baseUrl,
      driver: db.driver,
      supportedScopes: [...ALL_MCP_SCOPES],
      discovery: {
        protectedResource: `${baseUrl}/.well-known/oauth-protected-resource`,
        authorizationServer: `${baseUrl}/.well-known/oauth-authorization-server`,
        register: `${baseUrl}/oauth/register`,
        authorize: `${baseUrl}/oauth/authorize`,
        token: `${baseUrl}/oauth/token`,
        revoke: `${baseUrl}/oauth/revoke`,
        introspect: `${baseUrl}/oauth/introspect`
      },
      apiKeys,
      oauthClients,
      tools: ALL_MCP_TOOLS.map((t) => {
        const p = policies.get(t.name);
        return {
          name: t.name,
          title: t.title,
          titleAr: t.titleAr,
          description: t.description,
          domain: t.domain,
          requiredScope: t.requiredScope,
          readOnly: Boolean(t.readOnly),
          destructive: Boolean(t.destructive),
          outputTemplate: t.outputTemplate ?? null,
          enabled: p ? p.enabled : true,
          requiresConfirmation: p ? p.requiresConfirmation : Boolean(t.defaultRequiresConfirmation),
          rateLimitPerMin: p ? p.rateLimitPerMin : (t.defaultRateLimitPerMin ?? 60)
        };
      }),
      confirmations,
      audit: {
        total: audit.total,
        logs: audit.logs
      },
      pluginBundle: buildDownloadablePluginBundle(baseUrl)
    };
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل لوحة إدارة MCP.' : 'Could not load MCP admin console.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }

  return <McpWorkbench locale={locale} initialData={initialData} />;
}
