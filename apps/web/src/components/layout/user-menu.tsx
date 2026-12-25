'use client';

import { useState } from 'react';
import {
  ClipboardCheck,
  LogIn,
  LogOut,
  Plug,
  Scale,
  Shapes,
  Upload,
  Users
} from 'lucide-react';
import { useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import type { CurrentUserSummary } from '@/lib/qke-current-user';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function roleLabel(roleKey: string, ar: boolean): string {
  if (roleKey === 'qke_administrator') return ar ? 'مدير النظام' : 'Administrator';
  if (roleKey === 'qke_senior_reviewer') return ar ? 'مراجع أقدم' : 'Senior reviewer';
  if (roleKey === 'qke_reviewer') return ar ? 'مراجع' : 'Reviewer';
  return roleKey;
}

export function UserMenu({ user }: { user: CurrentUserSummary | null }) {
  const locale = useLocale();
  const ar = locale === 'ar';
  const [signingOut, setSigningOut] = useState(false);

  if (!user) {
    return (
      <Button variant="default" size="sm" asChild className="h-8 gap-1.5 px-2.5 text-xs">
        <Link href="/review/morphology/login" prefetch={false}>
          <LogIn className="size-3.5" />
          <span className="hidden sm:inline">{ar ? 'تسجيل الدخول' : 'Sign in'}</span>
        </Link>
      </Button>
    );
  }

  const perms = new Set(user.permissions);
  const quickLinks = [
    perms.has('qke.morphology.review.read') && {
      href: '/review/morphology',
      label: ar ? 'مراجعة الصرف' : 'Morphology review',
      icon: ClipboardCheck
    },
    (perms.has('qke.quran.import') || perms.has('qke.morphology.review.decide')) && {
      href: '/admin/collections',
      label: ar ? 'إدارة الأنماط' : 'Manage patterns',
      icon: Shapes
    },
    perms.has('qke.morphology.license.review') && {
      href: '/admin/morphology/licenses',
      label: ar ? 'تراخيص المصادر' : 'Source licenses',
      icon: Scale
    },
    perms.has('qke.quran.import') && {
      href: '/admin/imports',
      label: ar ? 'استيراد المصحف' : 'Quran imports',
      icon: Upload
    },
    (perms.has('qke.mcp.manage') || perms.has('qke.users.manage')) && {
      href: '/admin/mcp',
      label: ar ? 'خادم MCP والوكلاء' : 'MCP server',
      icon: Plug
    },
    perms.has('qke.users.manage') && {
      href: '/admin/users',
      label: ar ? 'المستخدمون والأدوار' : 'Users & roles',
      icon: Users
    }
  ].filter(Boolean) as Array<{ href: string; label: string; icon: typeof ClipboardCheck }>;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch('/api/reviewer/logout', { method: 'POST', cache: 'no-store' });
    } finally {
      window.location.assign(`/${locale}`);
    }
  }

  return (
    <DropdownMenu dir={ar ? 'rtl' : 'ltr'}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 gap-2 px-1.5 text-xs"
          aria-label={ar ? 'قائمة حساب المستخدم' : 'User account menu'}
        >
          <Avatar className="size-6 border border-border">
            <AvatarFallback className="bg-accent text-[10px] font-semibold text-accent-foreground">
              {initialsOf(user.displayName)}
            </AvatarFallback>
          </Avatar>
          <span className="hidden max-w-[120px] truncate font-medium text-foreground md:inline">
            {user.displayName}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={ar ? 'start' : 'end'} className="w-64">
        <DropdownMenuLabel className="space-y-1.5 font-normal">
          <div className="text-sm font-semibold leading-none text-foreground">{user.displayName}</div>
          <div className="truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
            {user.email}
          </div>
          {user.roles.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {user.roles.map((r) => (
                <Badge key={r} variant="secondary" className="text-[10px] font-normal">
                  {roleLabel(r, ar)}
                </Badge>
              ))}
            </div>
          )}
        </DropdownMenuLabel>

        {quickLinks.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {quickLinks.map(({ href, label, icon: Icon }) => (
                <DropdownMenuItem key={href} asChild>
                  <Link href={href} prefetch={false} className="cursor-pointer gap-2">
                    <Icon className="size-4 text-muted-foreground" />
                    <span>{label}</span>
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={signingOut}
          onSelect={(e) => {
            e.preventDefault();
            void handleSignOut();
          }}
          className="cursor-pointer gap-2 text-destructive focus:text-destructive"
        >
          {signingOut ? <Spinner className="size-4" /> : <LogOut className="size-4" />}
          <span>{signingOut ? (ar ? 'جارٍ تسجيل الخروج…' : 'Signing out…') : ar ? 'تسجيل الخروج' : 'Sign out'}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
