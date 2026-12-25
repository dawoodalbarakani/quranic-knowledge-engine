import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { MorphologyWorkbench, type ReviewAnalysis } from '@/components/review/morphology-workbench';
import { StatusAlert } from '@/components/shared';

export const dynamic = 'force-dynamic';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
type QueueResponse = { analyses: ReviewAnalysis[]; pagination: { returned: number } };
type IdentityResponse = { reviewer: { permissions: string[] } };

export default async function MorphologyReviewPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const ar = locale === 'ar';
  const token = (await cookies()).get('qke_reviewer_session')?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  let response: Response;
  let identityResponse: Response;
  try {
    [response, identityResponse] = await Promise.all([
      fetch(`${API}/v1/review/morphology?status=unreviewed&limit=50&offset=0`, {
        headers: { Authorization: `Bearer ${token}` }, cache: 'no-store'
      }),
      fetch(`${API}/v1/auth/me`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store'
      })
    ]);
  } catch {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر الاتصال بخدمة المراجعة' : 'Could not reach the review service'}
          className="mx-auto max-w-xl"
        >
          {ar ? 'تحقق من اتصال خدمة البيانات ثم أعد تحميل الصفحة.' : 'Check the data service connection and reload the page.'}
        </StatusAlert>
      </main>
    );
  }
  if (response.status === 401 || response.status === 403 || identityResponse.status === 401 || identityResponse.status === 403) redirect(`/${locale}/review/morphology/login`);
  if (!response.ok) {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر تحميل قائمة المراجعة' : 'Could not load the review queue'}
          className="mx-auto max-w-xl"
        >
          {ar ? 'أعد المحاولة بعد قليل.' : 'Please try again shortly.'}
        </StatusAlert>
      </main>
    );
  }
  if (!identityResponse.ok) {
    return (
      <main className="container-shell py-16">
        <StatusAlert
          tone="error"
          icon={<AlertCircle className="size-4" />}
          title={ar ? 'تعذر التحقق من صلاحيات المراجع' : 'Could not verify reviewer permissions'}
          className="mx-auto max-w-xl"
        />
      </main>
    );
  }
  const queue = await response.json() as QueueResponse;
  const identity = await identityResponse.json() as IdentityResponse;
  const canDecide = identity.reviewer.permissions.includes('qke.morphology.review.decide');
  return <MorphologyWorkbench locale={locale} initialAnalyses={queue.analyses ?? []} canDecide={canDecide} />;
}
