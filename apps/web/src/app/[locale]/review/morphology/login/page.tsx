import type { Metadata } from 'next';
import { BookOpenText, ShieldCheck } from 'lucide-react';
import { ReviewerLoginForm } from '@/components/review/reviewer-login-form';

export const metadata: Metadata = { title: 'Reviewer sign in' };

export default async function ReviewerLoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const ar = locale === 'ar';
  return <section className="container-shell grid min-h-[72vh] items-center py-14 md:grid-cols-[1fr_.9fr] md:gap-16">
    <div className="mx-auto w-full max-w-md">
      <div className="mb-8 flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground"><BookOpenText className="size-6" /></span>
        <div><p className="font-semibold">{ar ? 'مِداد' : 'Midad'}</p><p className="text-xs text-muted-foreground">QURANIC KNOWLEDGE ENGINE</p></div>
      </div>
      <p className="text-xs font-semibold tracking-[.16em] text-muted-foreground">{ar ? 'مساحة الباحثين' : 'RESEARCHER WORKSPACE'}</p>
      <h1 className="mt-3 font-serif text-3xl font-semibold">{ar ? 'تسجيل دخول المراجع' : 'Reviewer sign in'}</h1>
      <p className="mt-3 mb-8 text-sm leading-7 text-muted-foreground">{ar ? 'هذه المساحة مخصصة للمراجعين المعتمدين. استخدم بيانات حسابك الفردي للوصول إلى تحليلات الكلمات ومصادرها.' : 'This workspace is for authorized reviewers. Sign in with your individual account to inspect word analyses and their sources.'}</p>
      <ReviewerLoginForm />
      <p className="mt-6 text-center text-xs text-muted-foreground">{ar ? 'الجلسة محمية وتنتهي تلقائياً بعد ثماني ساعات.' : 'Sessions are protected and expire automatically after eight hours.'}</p>
    </div>
    <aside className="hidden rounded-[2rem] border border-border bg-card p-10 md:block">
      <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary"><ShieldCheck className="size-6" /></span>
      <h2 className="mt-8 font-serif text-2xl font-semibold">{ar ? 'مراجعة قائمة على الدليل' : 'Evidence-led review'}</h2>
      <p className="mt-4 text-sm leading-8 text-muted-foreground">{ar ? 'كل تحليل مرتبط بموضع الكلمة وبيانات المصدر والإحالات المتاحة. لا يُنشر الجذر أو التحليل المعتمد إلا بعد استيفاء شروط الإسناد والترخيص والمراجعة.' : 'Every analysis is tied to a word occurrence, source dataset, and available citations. No root or analysis becomes public until provenance, licensing, and review requirements are met.'}</p>
      <div className="mt-8 border-t border-border pt-6 text-xs leading-6 text-muted-foreground">{ar ? 'المراجعة العلمية مسؤولية بشرية، ولا تُنشأ جذور أو تحليلات تلقائياً.' : 'Scholarly review remains a human responsibility. Roots and analyses are never inferred automatically.'}</div>
    </aside>
  </section>;
}
