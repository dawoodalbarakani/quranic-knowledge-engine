import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import {
  getDatabaseOverview,
  inspectDatabaseTable,
  type McpDb
} from '@qke/mcp';
import { DatabaseWorkbench } from '@/components/admin/database-workbench';
import { AccessDeniedCard, StatusAlert } from '@/components/shared';
import { getCurrentUser } from '@/lib/qke-current-user';
import { getDb } from '@/lib/qke-db';
import { canManageMcp } from '@/lib/qke-mcp-access';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';

export default async function AdminDatabasePage({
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
        title={ar ? 'صلاحية إدارة قاعدة البيانات مطلوبة' : 'Database administration permission required'}
        description={
          ar
            ? 'هذه الصفحة مخصصة للمديرين المخوّلين بإدارة جداول قاعدة البيانات والاستعلامات وصيانة النظام.'
            : 'This console is restricted to administrators authorized to manage database tables, SQL queries, and maintenance operations.'
        }
      />
    );
  }

  let overview;
  let initialInspection = null;
  try {
    const db = getDb() as unknown as McpDb;
    overview = await getDatabaseOverview(db);
    const defaultTable = overview.tables[0]?.name;
    if (defaultTable) {
      initialInspection = await inspectDatabaseTable(db, defaultTable, { page: 1, pageSize: 25 });
    }
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل بيانات قاعدة البيانات.' : 'Could not load database inspection data.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }

  return <DatabaseWorkbench locale={locale} initialOverview={overview} initialInspection={initialInspection} />;
}
