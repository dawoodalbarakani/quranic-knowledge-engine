import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { ReviewerLoginForm } from '@/components/review/reviewer-login-form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { needsInitialSetup } from '@/lib/qke-auth';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';

export const dynamic = 'force-dynamic';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: locale === 'ar' ? 'تسجيل دخول المراجع' : 'Reviewer sign in' };
}

export default async function ReviewerLoginPage({
  params,
  searchParams
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale } = await params;
  const { next } = await searchParams;
  const ar = locale === 'ar';
  const existingToken = (await cookies()).get(SESSION_COOKIE)?.value;
  if (existingToken) {
    let alreadyAuthenticated = false;
    try {
      const check = await fetch(`${API}/v1/auth/me`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${existingToken}` },
        cache: 'no-store'
      });
      alreadyAuthenticated = check.ok;
    } catch {
      alreadyAuthenticated = false;
    }
    if (alreadyAuthenticated) {
      const safeNext =
        typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
          ? next
          : `/${locale}/review/morphology`;
      redirect(safeNext);
    }
  }
  let initialNeedsSetup = false;
  try {
    initialNeedsSetup = await needsInitialSetup();
  } catch {
    initialNeedsSetup = false;
  }

  return (
    <section className="container-shell grid min-h-[68vh] items-center gap-8 py-10 md:grid-cols-[1fr_0.9fr] md:gap-12">
      <Card className="mx-auto w-full max-w-md gap-0 p-6 md:p-8">
        <CardHeader className="gap-2 p-0">
          <p className="text-xs font-medium text-muted-foreground">{ar ? 'مساحة الباحثين' : 'Researcher workspace'}</p>
          <CardTitle className="text-2xl font-semibold tracking-tight text-foreground">
            <h1>{ar ? 'تسجيل دخول المراجع' : 'Reviewer sign in'}</h1>
          </CardTitle>
          <CardDescription className="text-sm leading-6">
            {ar
              ? 'هذه المساحة مخصصة للمراجعين المعتمدين. استخدم حسابك الفردي للوصول إلى تحليلات الكلمات ومصادرها.'
              : 'Sign in with your individual reviewer account to inspect word analyses and source records.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="mt-6 p-0">
          <ReviewerLoginForm initialNeedsSetup={initialNeedsSetup} />
          <Separator className="mt-5 mb-4" />
          <p className="text-xs text-muted-foreground">
            {ar ? 'الجلسة محمية وتنتهي تلقائياً بعد 8 ساعات.' : 'Sessions are HTTP-only and expire after 8 hours.'}
          </p>
        </CardContent>
      </Card>

      <Card className="hidden gap-0 p-8 md:block">
        <aside>
          <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
            <ShieldCheck className="size-4 text-primary" />
            <span>{ar ? 'مراجعة قائمة على الدليل' : 'Evidence-led review'}</span>
          </div>
          <p className="mt-4 text-sm leading-7 text-muted-foreground">
            {ar
              ? 'كل تحليل مرتبط بموضع الكلمة وبيانات المصدر والإحالات المتاحة. لا يُنشر الجذر أو التحليل المعتمد إلا بعد استيفاء شروط الإسناد والترخيص والمراجعة.'
              : 'Every analysis is tied to a word occurrence, source dataset, and available citations. No root or analysis becomes public until provenance, licensing, and review requirements are met.'}
          </p>
          <Separator className="my-6" />
          <dl className="grid gap-3 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{ar ? 'نموذج التشغيل' : 'Deployment model'}</dt>
              <dd className="font-medium text-foreground">{ar ? 'نسخة مستقلة (مستخدمون بأدوار)' : 'Single-tenant RBAC'}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{ar ? 'إنشاء الجذور التلقائي' : 'Synthetic root inference'}</dt>
              <dd className="font-medium text-foreground">{ar ? 'معطّل بالكامل' : 'Disabled'}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{ar ? 'سجل التدقيق' : 'Audit trail'}</dt>
              <dd className="font-medium text-foreground">{ar ? 'غير قابل للتعديل' : 'Immutable append-only'}</dd>
            </div>
          </dl>
        </aside>
      </Card>
    </section>
  );
}
