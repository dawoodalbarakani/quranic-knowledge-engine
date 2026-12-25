import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { UsersWorkbench, type ManagedUser } from '@/components/admin/users-workbench';
import { AccessDeniedCard, StatusAlert } from '@/components/shared';

export const dynamic = 'force-dynamic';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export default async function AdminUsersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const token = (await cookies()).get('qke_reviewer_session')?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  const headers = { Authorization: `Bearer ${token}` };
  let data: Response;
  try {
    data = await fetch(`${API}/v1/admin/users`, { headers, cache: 'no-store' });
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر الاتصال بخدمة إدارة المستخدمين.' : 'Could not reach the user management service.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }

  if (data.status === 401) redirect(`/${locale}/review/morphology/login`);
  if (data.status === 403) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية مدير النظام مطلوبة' : 'Administrator permission required'}
        description={
          ar
            ? 'هذه الصفحة متاحة فقط للحسابات التي تحمل صلاحية إدارة المستخدمين والأدوار.'
            : 'This workspace is restricted to accounts with user management permission.'
        }
      />
    );
  }
  if (!data.ok) {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل قائمة المستخدمين.' : 'Could not load user accounts.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }

  const result = (await data.json()) as {
    currentUserId: string;
    users: ManagedUser[];
  };

  return (
    <UsersWorkbench
      locale={locale}
      currentUserId={result.currentUserId}
      initialUsers={result.users ?? []}
    />
  );
}
