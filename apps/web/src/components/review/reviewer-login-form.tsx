'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useLocale } from 'next-intl';
import { ArrowLeft, ArrowRight, LockKeyhole, ShieldPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { LabeledField, StatusAlert } from '@/components/shared';

export function ReviewerLoginForm({ initialNeedsSetup }: { initialNeedsSetup?: boolean }) {
  const locale = useLocale();
  const ar = locale === 'ar';
  const [needsSetup, setNeedsSetup] = useState(initialNeedsSetup ?? false);
  const [checkingSetup, setCheckingSetup] = useState(initialNeedsSetup === undefined);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialNeedsSetup !== undefined) return;
    let active = true;
    void fetch('/api/reviewer/setup', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return { needsSetup: false };
        return (await res.json()) as { needsSetup?: boolean };
      })
      .then((data) => {
        if (active) setNeedsSetup(Boolean(data.needsSetup));
      })
      .catch(() => {
        if (active) setNeedsSetup(false);
      })
      .finally(() => {
        if (active) setCheckingSetup(false);
      });
    return () => {
      active = false;
    };
  }, [initialNeedsSetup]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (needsSetup) {
      if (displayName.trim().length < 2) {
        setError(ar ? 'أدخل اسماً من حرفين على الأقل.' : 'Display name must contain at least 2 characters.');
        return;
      }
      if (password.length < 12) {
        setError(ar ? 'يجب أن تتكون كلمة المرور من 12 حرفاً على الأقل.' : 'Password must be at least 12 characters.');
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      const endpoint = needsSetup ? '/api/reviewer/setup' : '/api/reviewer/login';
      const body = needsSetup ? { displayName: displayName.trim(), email, password } : { email, password };
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'qke-web'
        },
        body: JSON.stringify(body)
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(
          response.status === 429
            ? ar
              ? 'محاولات كثيرة. حاول مرة أخرى لاحقاً.'
              : 'Too many attempts. Try again later.'
            : (data.error ?? (ar ? 'تعذر إتمام الطلب.' : 'Unable to complete the request.'))
        );
        return;
      }

      const verify = await fetch('/api/reviewer/me', {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!verify.ok) {
        setError(
          ar
            ? 'تم التحقق من الحساب، لكن المتصفح لم يحفظ ملف تعريف الجلسة داخل الإطار. افتح التطبيق في علامة تبويب جديدة أو فعّل ملفات تعريف الارتباط ثم أعد المحاولة.'
            : 'Credentials were accepted, but your browser did not retain the session cookie inside this frame. Open the app in a new tab or allow cookies and try again.'
        );
        return;
      }

      const nextRaw = new URLSearchParams(window.location.search).get('next') ?? '';
      const safeNext =
        nextRaw.startsWith('/') && !nextRaw.startsWith('//') && !nextRaw.startsWith('/\\')
          ? nextRaw
          : `/${locale}/review/morphology`;
      window.location.assign(safeNext);
    } catch {
      setError(ar ? 'تعذر الاتصال بخدمة المراجعين.' : 'Could not reach the reviewer service.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {needsSetup && !checkingSetup && (
        <StatusAlert
          tone="success"
          title={ar ? 'الإعداد الأولي لحساب المسؤول' : 'Initial administrator setup'}
        >
          {ar
            ? 'لم يُنشأ أي حساب بعد في قاعدة البيانات. أنشئ حساب المسؤول الأول الآن؛ سيُغلق هذا النموذج تلقائياً بعد الإنشاء.'
            : 'No user account exists yet. Create the first administrator account now; this form locks permanently once created.'}
        </StatusAlert>
      )}
      {needsSetup && !checkingSetup && (
        <LabeledField htmlFor="reviewer-name" label={ar ? 'الاسم الكامل' : 'Display name'}>
          <Input
            id="reviewer-name"
            type="text"
            autoComplete="name"
            required
            minLength={2}
            maxLength={120}
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder={ar ? 'مسؤول النظام' : 'Lead Reviewer'}
          />
        </LabeledField>
      )}
      <LabeledField htmlFor="reviewer-email" label={ar ? 'البريد الإلكتروني' : 'Email address'}>
        <Input
          id="reviewer-email"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          maxLength={320}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          dir="ltr"
        />
      </LabeledField>
      <LabeledField
        htmlFor="reviewer-password"
        label={ar ? 'كلمة المرور' : 'Password'}
        hint={needsSetup && !checkingSetup ? (ar ? '12 حرفاً على الأقل' : '12+ characters') : undefined}
      >
        <Input
          id="reviewer-password"
          type="password"
          autoComplete={needsSetup ? 'new-password' : 'current-password'}
          required
          minLength={needsSetup ? 12 : undefined}
          maxLength={1024}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          dir="ltr"
        />
      </LabeledField>
      {error && <StatusAlert tone="error">{error}</StatusAlert>}
      <Button type="submit" className="w-full" disabled={busy || checkingSetup}>
        {busy || checkingSetup ? (
          <Spinner className="size-4" />
        ) : needsSetup ? (
          <ShieldPlus className="size-4" />
        ) : (
          <LockKeyhole className="size-4" />
        )}
        {checkingSetup
          ? ar
            ? 'جارٍ التحقق…'
            : 'Checking…'
          : busy
            ? ar
              ? 'جارٍ المعالجة…'
              : 'Please wait…'
            : needsSetup
              ? ar
                ? 'إنشاء حساب المسؤول والدخول'
                : 'Create administrator & sign in'
              : ar
                ? 'دخول مساحة المراجعة'
                : 'Sign in to review'}
        {ar ? <ArrowLeft className="size-4" /> : <ArrowRight className="size-4" />}
      </Button>
    </form>
  );
}
