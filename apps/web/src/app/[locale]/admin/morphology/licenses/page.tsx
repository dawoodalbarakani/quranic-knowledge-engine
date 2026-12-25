import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { LicenseWorkbench, type LicenseDataset } from '@/components/admin/license-workbench';
import { AccessDeniedCard, StatusAlert } from '@/components/shared';

export const dynamic = 'force-dynamic';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export default async function MorphologyLicenseAdminPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const token = (await cookies()).get('qke_reviewer_session')?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  const headers = { Authorization: `Bearer ${token}` };
  let identity: Response;
  let data: Response;
  try {
    [identity, data] = await Promise.all([
      fetch(`${API}/v1/auth/me`, { method: 'POST', headers, cache: 'no-store' }),
      fetch(`${API}/v1/admin/morphology/licenses`, { headers, cache: 'no-store' })
    ]);
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر الاتصال بخدمة التراخيص.' : 'Could not reach the license service.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }
  if (identity.status === 401 || data.status === 401) redirect(`/${locale}/review/morphology/login`);
  if (identity.status === 403 || data.status === 403) {
    return (
      <AccessDeniedCard
        icon={<ShieldCheck className="size-6" />}
        title={ar ? 'صلاحية إدارية مطلوبة' : 'Administrator permission required'}
        description={
          ar
            ? 'هذه المساحة متاحة فقط لحساب يحمل صلاحية مراجعة تراخيص المصادر.'
            : 'This workspace is restricted to accounts with the morphology license review permission.'
        }
      />
    );
  }
  if (!identity.ok || !data.ok) {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل سجلات التراخيص.' : 'Could not load license records.'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }
  const result = await data.json() as { datasets: LicenseDataset[] };
  return <LicenseWorkbench locale={locale} initialDatasets={result.datasets ?? []} />;
}