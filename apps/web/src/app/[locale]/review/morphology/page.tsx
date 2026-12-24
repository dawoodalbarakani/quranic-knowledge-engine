import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { MorphologyWorkbench, type ReviewAnalysis } from '@/components/review/morphology-workbench';

const API = process.env.QKE_API_INTERNAL_URL ?? 'http://localhost:3000';
type QueueResponse = { analyses: ReviewAnalysis[]; pagination: { returned: number } };

export default async function MorphologyReviewPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const token = (await cookies()).get('qke_reviewer_session')?.value;
  if (!token) redirect(`/${locale}/review/morphology/login`);

  let response: Response;
  try {
    response = await fetch(`${API}/v1/review/morphology?status=unreviewed&limit=50&offset=0`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store'
    });
  } catch {
    return <div className="container-shell py-20"><div className="mx-auto max-w-xl rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center"><AlertCircle className="mx-auto size-7 text-destructive" /><h1 className="mt-4 font-semibold">{locale === 'ar' ? 'تعذر الاتصال بخدمة المراجعة' : 'Could not reach the review service'}</h1><p className="mt-2 text-sm text-muted-foreground">{locale === 'ar' ? 'تحقق من اتصال خدمة البيانات ثم أعد تحميل الصفحة.' : 'Check the data service connection and reload the page.'}</p></div></div>;
  }
  if (response.status === 401 || response.status === 403) redirect(`/${locale}/review/morphology/login`);
  if (!response.ok) return <div className="container-shell py-20"><div role="alert" className="mx-auto max-w-xl rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center"><AlertCircle className="mx-auto size-7 text-destructive" /><h1 className="mt-4 font-semibold">{locale === 'ar' ? 'تعذر تحميل قائمة المراجعة' : 'Could not load the review queue'}</h1><p className="mt-2 text-sm text-muted-foreground">{locale === 'ar' ? 'أعد المحاولة بعد قليل.' : 'Please try again shortly.'}</p></div></div>;
  const queue = await response.json() as QueueResponse;
  return <MorphologyWorkbench locale={locale} initialAnalyses={queue.analyses ?? []} />;
}
