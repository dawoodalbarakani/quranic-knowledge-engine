'use client';

import { useEffect, useState } from 'react';
import {
  BookOpenText,
  ClipboardCheck,
  Database,
  Languages,
  LayoutGrid,
  LogIn,
  LogOut,
  Moon,
  Plug,
  Scale,
  Search,
  Shapes,
  Sun,
  Upload,
  Users
} from 'lucide-react';
import { useLocale } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import type { CurrentUserSummary } from '@/lib/qke-current-user';

export function CommandMenu({
  user,
  dark,
  onToggleTheme
}: {
  user: CurrentUserSummary | null;
  dark: boolean;
  onToggleTheme: () => void;
}) {
  const locale = useLocale();
  const ar = locale === 'ar';
  const router = useRouter();
  const pathname = usePathname();
  const otherLocale = ar ? 'en' : 'ar';
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const perms = new Set(user?.permissions ?? []);

  function run(action: () => void) {
    setOpen(false);
    action();
  }

  async function handleSignOut() {
    setOpen(false);
    try {
      await fetch('/api/reviewer/logout', { method: 'POST', cache: 'no-store' });
    } finally {
      window.location.assign(`/${locale}`);
    }
  }

  const governanceItems = [
    perms.has('qke.morphology.review.read') && {
      href: '/review/morphology',
      label: ar ? 'مراجعة التحليلات الصرفية' : 'Morphology review',
      icon: ClipboardCheck
    },
    (perms.has('qke.quran.import') || perms.has('qke.morphology.review.decide')) && {
      href: '/admin/collections',
      label: ar ? 'إدارة مجموعات الأنماط' : 'Manage pattern collections',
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
      label: ar ? 'خادم MCP والوكلاء' : 'MCP server & AI agents',
      icon: Plug
    },
    (perms.has('qke.mcp.manage') || perms.has('qke.users.manage')) && {
      href: '/admin/database',
      label: ar ? 'إدارة قاعدة البيانات' : 'Database management',
      icon: Database
    },
    perms.has('qke.users.manage') && {
      href: '/admin/users',
      label: ar ? 'المستخدمون والأدوار' : 'Users & roles',
      icon: Users
    }
  ].filter(Boolean) as Array<{ href: string; label: string; icon: typeof ClipboardCheck }>;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-8 gap-2 px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground md:w-48 md:justify-between lg:w-56"
        aria-label={ar ? 'فتح قائمة الأوامر والبحث السريع' : 'Open command menu'}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          <Search className="size-3.5 shrink-0" />
          <span className="hidden md:inline">{ar ? 'بحث سريع…' : 'Search…'}</span>
        </span>
        <KbdGroup className="hidden md:inline-flex" dir="ltr">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </Button>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title={ar ? 'لوحة الأوامر' : 'Command menu'}
        description={
          ar
            ? 'انتقل بسرعة بين الصفحات أو نفّذ إجراءات الواجهة.'
            : 'Jump to pages or run workspace actions.'
        }
        className="max-w-lg"
      >
        <CommandInput
          placeholder={ar ? 'اكتب للانتقال أو تنفيذ أمر…' : 'Type a command or search pages…'}
          dir={ar ? 'rtl' : 'ltr'}
        />
        <CommandList dir={ar ? 'rtl' : 'ltr'}>
          <CommandEmpty>{ar ? 'لا توجد نتائج مطابقة.' : 'No matching commands found.'}</CommandEmpty>

          <CommandGroup heading={ar ? 'الاستكشاف' : 'Explore'}>
            <CommandItem onSelect={() => run(() => router.push('/'))}>
              <LayoutGrid className="size-4" />
              <span>{ar ? 'لوحة المعلومات' : 'Dashboard overview'}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => router.push('/search'))}>
              <Search className="size-4" />
              <span>{ar ? 'البحث القرآني' : 'Quran search'}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => router.push('/quran'))}>
              <BookOpenText className="size-4" />
              <span>{ar ? 'المصحف الشريف' : 'Quran reader'}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => router.push('/collections'))}>
              <Shapes className="size-4" />
              <span>{ar ? 'مجموعات الأنماط' : 'Pattern collections'}</span>
            </CommandItem>
          </CommandGroup>

          {governanceItems.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading={ar ? 'المراجعة والحوكمة' : 'Governance'}>
                {governanceItems.map(({ href, label, icon: Icon }) => (
                  <CommandItem key={href} onSelect={() => run(() => router.push(href))}>
                    <Icon className="size-4" />
                    <span>{label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}

          <CommandSeparator />
          <CommandGroup heading={ar ? 'الإعدادات السريعة' : 'Preferences'}>
            <CommandItem onSelect={() => run(onToggleTheme)}>
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              <span>
                {dark
                  ? ar
                    ? 'التبديل إلى الوضع الفاتح'
                    : 'Switch to light mode'
                  : ar
                    ? 'التبديل إلى الوضع الداكن'
                    : 'Switch to dark mode'}
              </span>
            </CommandItem>
            <CommandItem onSelect={() => run(() => router.replace(pathname, { locale: otherLocale }))}>
              <Languages className="size-4" />
              <span>{otherLocale === 'ar' ? 'التبديل إلى العربية' : 'Switch to English'}</span>
            </CommandItem>
            {user ? (
              <CommandItem onSelect={() => void handleSignOut()}>
                <LogOut className="size-4 text-destructive" />
                <span>{ar ? 'تسجيل الخروج' : 'Sign out'}</span>
              </CommandItem>
            ) : (
              <CommandItem onSelect={() => run(() => router.push('/review/morphology/login'))}>
                <LogIn className="size-4" />
                <span>{ar ? 'تسجيل الدخول' : 'Sign in'}</span>
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
