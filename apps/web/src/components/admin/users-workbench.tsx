'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  KeyRound,
  Plus,
  RefreshCw,
  UserCheck,
  UserMinus,
  Users
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  EmptyState,
  LabeledField,
  PageHeader,
  StatStrip,
  StatusAlert
} from '@/components/shared';

export type ManagedUser = {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'disabled';
  role_key: string;
  last_login_at: string | null;
  created_at: string;
};

const ROLE_OPTIONS = ['qke_reviewer', 'qke_senior_reviewer', 'qke_administrator'] as const;

export function UsersWorkbench({
  locale,
  currentUserId,
  initialUsers
}: {
  locale: string;
  currentUserId: string;
  initialUsers: ManagedUser[];
}) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);

  const [users, setUsers] = useState<ManagedUser[]>(initialUsers);
  const [filter, setFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [message, setMessage] = useState('');

  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<(typeof ROLE_OPTIONS)[number]>('qke_reviewer');
  const [newPassword, setNewPassword] = useState('');

  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const roleLabel = (key: string) => {
    if (key === 'qke_administrator') return t('Administrator', 'مسؤول النظام');
    if (key === 'qke_senior_reviewer') return t('Senior reviewer', 'مراجع أول');
    return t('Reviewer', 'مراجع');
  };

  const filtered = useMemo(
    () => (filter === 'all' ? users : users.filter((u) => u.status === filter)),
    [filter, users]
  );

  async function refresh() {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t('Could not load users.', 'تعذر تحميل المستخدمين.'));
      setUsers(data.users ?? []);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t('Could not load users.', 'تعذر تحميل المستخدمين.'));
    } finally {
      setBusy(false);
    }
  }

  async function createUser(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: newName.trim(),
          email: newEmail.trim(),
          roleKey: newRole,
          password: newPassword
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? t('Could not create user.', 'تعذر إنشاء الحساب.'));
        return;
      }
      setUsers((prev) => [...prev, data.user as ManagedUser]);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('qke_reviewer');
      setShowAdd(false);
      setMessage(t('Account created and ready for sign-in.', 'تم إنشاء الحساب وهو جاهز لتسجيل الدخول.'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Could not create user.', 'تعذر إنشاء الحساب.'));
    } finally {
      setBusy(false);
    }
  }

  async function patchUser(userId: string, body: Record<string, unknown>, okText: string) {
    setBusy(true);
    setErrorMsg('');
    setMessage('');
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? t('Could not update account.', 'تعذر تحديث الحساب.'));
        return false;
      }
      const updated = data.user as ManagedUser;
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setMessage(okText);
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Could not update account.', 'تعذر تحديث الحساب.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitReset(e: FormEvent) {
    e.preventDefault();
    if (!resetUserId) return;
    const ok = await patchUser(
      resetUserId,
      { password: resetPassword },
      t('Password reset and active sessions revoked.', 'تمت إعادة تعيين كلمة المرور وإلغاء الجلسات النشطة.')
    );
    if (ok) {
      setResetUserId(null);
      setResetPassword('');
    }
  }

  const activeCount = users.filter((u) => u.status === 'active').length;
  const adminCount = users.filter((u) => u.status === 'active' && u.role_key === 'qke_administrator').length;

  return (
    <div className="container-shell space-y-6 py-8 md:py-10">
      <PageHeader
        eyebrow={t('Administration · Access control', 'الإدارة · صلاحيات الوصول')}
        title={t('Users & roles', 'المستخدمون والأدوار')}
        description={t(
          'Manage reviewer, senior reviewer, and administrator accounts inside this single-tenant instance. Disabling an account revokes active sessions immediately.',
          'أدر حسابات المراجعين والمراجعين الأوائل والمسؤولين ضمن هذه النسخة المستقلة. يؤدي تعطيل أي حساب إلى إنهاء جلساته النشطة فوراً.'
        )}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={busy}>
              <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />
              {t('Refresh', 'تحديث')}
            </Button>
            <Button size="sm" onClick={() => setShowAdd((v) => !v)}>
              <Plus className="size-4" />
              {t('Add user', 'إضافة مستخدم')}
            </Button>
          </>
        }
      />

      <StatStrip
        locale={locale}
        items={[
          { label: t('Total accounts', 'إجمالي الحسابات'), value: users.length },
          { label: t('Active accounts', 'الحسابات النشطة'), value: activeCount },
          { label: t('Active admins', 'المسؤولون النشطون'), value: adminCount }
        ]}
      />

      {errorMsg && <StatusAlert tone="error">{errorMsg}</StatusAlert>}
      {message && <StatusAlert tone="success">{message}</StatusAlert>}

      {showAdd && (
        <Card className="p-6">
          <form onSubmit={(e) => void createUser(e)} className="space-y-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Users className="size-4 text-primary" />
                <span>{t('Provision new account', 'إنشاء حساب جديد')}</span>
              </div>
              <Separator />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <LabeledField htmlFor="u-name" label={t('Full name', 'الاسم الكامل')}>
                <Input id="u-name" value={newName} onChange={(e) => setNewName(e.target.value)} minLength={2} maxLength={120} required />
              </LabeledField>
              <LabeledField htmlFor="u-email" label={t('Email address', 'البريد الإلكتروني')}>
                <Input id="u-email" type="email" dir="ltr" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
              </LabeledField>
              <LabeledField htmlFor="u-role" label={t('Role', 'الدور')}>
                <Select dir={ar ? 'rtl' : 'ltr'} value={newRole} onValueChange={(v) => setNewRole(v as (typeof ROLE_OPTIONS)[number])}>
                  <SelectTrigger id="u-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLE_OPTIONS.map((rk) => (
                      <SelectItem key={rk} value={rk}>{roleLabel(rk)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </LabeledField>
              <LabeledField htmlFor="u-pass" label={t('Temporary password (min 12 chars)', 'كلمة مرور مؤقتة (12 حرفاً على الأقل)')}>
                <Input
                  id="u-pass"
                  type="password"
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={12}
                  required
                />
              </LabeledField>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Button type="submit" disabled={busy}>{t('Create account', 'إنشاء الحساب')}</Button>
              <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>{t('Cancel', 'إلغاء')}</Button>
            </div>
          </form>
        </Card>
      )}

      {resetUserId && (
        <Card className="p-5">
          <form onSubmit={(e) => void submitReset(e)} className="space-y-3">
            <p className="text-sm font-semibold text-foreground">
              {t('Reset password', 'إعادة تعيين كلمة المرور')}:{' '}
              <span className="font-mono text-xs text-muted-foreground">
                {users.find((u) => u.id === resetUserId)?.email}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                type="password"
                dir="ltr"
                minLength={12}
                required
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder={t('New password (min 12 chars)', 'كلمة المرور الجديدة (12 حرفاً على الأقل)')}
                className="max-w-sm"
              />
              <Button type="submit" size="sm" disabled={busy}>{t('Save password', 'حفظ كلمة المرور')}</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => { setResetUserId(null); setResetPassword(''); }}>
                {t('Cancel', 'إلغاء')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)} dir={ar ? 'rtl' : 'ltr'}>
            <TabsList className="h-8">
              <TabsTrigger value="all" className="text-xs">{t('All', 'الكل')}</TabsTrigger>
              <TabsTrigger value="active" className="text-xs">{t('Active', 'نشط')}</TabsTrigger>
              <TabsTrigger value="disabled" className="text-xs">{t('Disabled', 'معطّل')}</TabsTrigger>
            </TabsList>
          </Tabs>
          <Badge variant="outline" className="font-mono text-xs tabular-nums">{filtered.length}</Badge>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="size-5 text-muted-foreground" />}
            title={t('No matching accounts.', 'لا توجد حسابات مطابقة.')}
          />
        ) : (
          <Table className="min-w-[740px] text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="px-5">{t('Account', 'الحساب')}</TableHead>
                <TableHead className="px-4">{t('Role', 'الدور')}</TableHead>
                <TableHead className="px-4">{t('Status', 'الحالة')}</TableHead>
                <TableHead className="px-4">{t('Last sign-in', 'آخر دخول')}</TableHead>
                <TableHead className="px-5 text-end">{t('Actions', 'إجراءات')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((user) => {
                const isSelf = user.id === currentUserId;
                return (
                  <TableRow key={user.id}>
                    <TableCell className="px-5 py-3">
                      <p className="font-medium text-foreground">
                        {user.display_name}{' '}
                        {isSelf ? <span className="text-[11px] font-normal text-muted-foreground">({t('you', 'أنت')})</span> : null}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground" dir="ltr">{user.email}</p>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <Select
                        dir={ar ? 'rtl' : 'ltr'}
                        value={user.role_key}
                        disabled={busy}
                        onValueChange={(value) =>
                          void patchUser(
                            user.id,
                            { roleKey: value },
                            t('Role updated.', 'تم تحديث الدور.')
                          )
                        }
                      >
                        <SelectTrigger aria-label={t(`Role for ${user.email}`, `دور ${user.email}`)} size="sm" className="w-[160px] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ROLE_OPTIONS.map((rk) => (
                            <SelectItem key={rk} value={rk}>{roleLabel(rk)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <Badge variant={user.status === 'active' ? 'default' : 'outline'}>
                        {user.status === 'active' ? t('Active', 'نشط') : t('Disabled', 'معطّل')}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 py-3 font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                      {user.last_login_at ? user.last_login_at.slice(0, 16).replace('T', ' ') : '—'}
                    </TableCell>
                    <TableCell className="px-5 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => { setResetUserId(user.id); setResetPassword(''); }}
                        >
                          <KeyRound className="size-3.5" />
                          {t('Password', 'كلمة المرور')}
                        </Button>
                        {user.status === 'active' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy || isSelf}
                            onClick={() =>
                              void patchUser(
                                user.id,
                                { status: 'disabled' },
                                t('Account disabled and sessions revoked.', 'تم تعطيل الحساب وإلغاء جلساته.')
                              )
                            }
                          >
                            <UserMinus className="size-3.5" />
                            {t('Disable', 'تعطيل')}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void patchUser(
                                user.id,
                                { status: 'active' },
                                t('Account reactivated.', 'تم تفعيل الحساب.')
                              )
                            }
                          >
                            <UserCheck className="size-3.5" />
                            {t('Enable', 'تفعيل')}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
