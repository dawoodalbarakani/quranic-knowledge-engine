'use client';

import { useState, type FormEvent } from 'react';
import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, LoaderCircle, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ReviewerLoginForm() {
  const locale = useLocale();
  const router = useRouter();
  const ar = locale === 'ar';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/reviewer/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) {
        setError(response.status === 429
          ? (ar ? 'محاولات كثيرة. حاول مرة أخرى لاحقاً.' : 'Too many attempts. Try again later.')
          : (data.error ?? (ar ? 'تعذر تسجيل الدخول.' : 'Unable to sign in.')));
        return;
      }
      router.replace(`/${locale}/review/morphology`);
      router.refresh();
    } catch {
      setError(ar ? 'تعذر الاتصال بخدمة المراجعين.' : 'Could not reach the reviewer service.');
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="space-y-5">
    <div className="space-y-2">
      <label htmlFor="reviewer-email" className="text-sm font-medium">{ar ? 'البريد الإلكتروني' : 'Email address'}</label>
      <Input id="reviewer-email" type="email" autoComplete="username" inputMode="email" required maxLength={320}
        value={email} onChange={(event) => setEmail(event.target.value)} dir="ltr" />
    </div>
    <div className="space-y-2">
      <label htmlFor="reviewer-password" className="text-sm font-medium">{ar ? 'كلمة المرور' : 'Password'}</label>
      <Input id="reviewer-password" type="password" autoComplete="current-password" required maxLength={1024}
        value={password} onChange={(event) => setPassword(event.target.value)} dir="ltr" />
    </div>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    <Button type="submit" className="w-full" disabled={busy}>
      {busy ? <LoaderCircle className="size-4 animate-spin" /> : <LockKeyhole className="size-4" />}
      {busy ? (ar ? 'جارٍ التحقق…' : 'Signing in…') : (ar ? 'دخول مساحة المراجعة' : 'Sign in to review')}
      {ar ? <ArrowLeft className="size-4" /> : <ArrowRight className="size-4" />}
    </Button>
  </form>;
}
