'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BookOpen,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Languages,
  LayoutGrid,
  Menu,
  Moon,
  Scale,
  Search,
  Shapes,
  Sun,
  Upload,
  Users
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { ServiceStatusBanner } from '@/components/layout/service-status-banner';
import { SiteFooter } from '@/components/layout/site-footer';
import { UserMenu } from '@/components/layout/user-menu';
import type { CurrentUserSummary } from '@/lib/qke-current-user';

function routeTitle(pathname: string, ar: boolean): string {
  if (pathname === '/') return ar ? 'نظرة عامة' : 'Overview';
  if (pathname.startsWith('/search')) return ar ? 'البحث القرآني' : 'Quran Search';
  if (pathname.startsWith('/collections')) return ar ? 'مجموعات الأنماط' : 'Collections';
  if (pathname.startsWith('/quran')) return ar ? 'المصحف الشريف' : 'Quran Text';
  if (pathname.startsWith('/review/morphology/login')) return ar ? 'تسجيل دخول المراجع' : 'Reviewer sign in';
  if (pathname.startsWith('/review/morphology')) return ar ? 'مراجعة الصرف' : 'Morphology Review';
  if (pathname.startsWith('/admin/morphology/licenses')) return ar ? 'تراخيص المصادر' : 'Source Licenses';
  if (pathname.startsWith('/admin/imports')) return ar ? 'استيراد المصحف' : 'Quran Imports';
  if (pathname.startsWith('/admin/users')) return ar ? 'المستخدمون والأدوار' : 'Users & Roles';
  if (pathname.startsWith('/words')) return ar ? 'تحليل الكلمة' : 'Word Analysis';
  if (pathname.startsWith('/roots')) return ar ? 'استكشاف الجذر' : 'Root Explorer';
  return ar ? 'مساحة العمل' : 'Workspace';
}

export function CloudShell({
  children,
  currentUser = null
}: {
  children: ReactNode;
  currentUser?: CurrentUserSummary | null;
}) {
  const t = useTranslations('navigation');
  const locale = useLocale();
  const ar = locale === 'ar';
  const pathname = usePathname();
  const otherLocale = ar ? 'en' : 'ar';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const htmlDark = document.documentElement.classList.contains('dark');
    let storedDark = false;
    try {
      storedDark = localStorage.getItem('qke_theme') === 'dark';
    } catch {
      // ignore storage errors
    }
    const next = htmlDark || storedDark;
    if (next !== htmlDark) {
      document.documentElement.classList.toggle('dark', next);
    }
    setDark(next);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  function toggleTheme() {
    const next = !dark;
    const value = next ? 'dark' : 'light';
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    document.cookie = `qke_theme=${value}; path=/; max-age=31536000; samesite=lax`;
    try {
      localStorage.setItem('qke_theme', value);
    } catch {
      // ignore storage errors
    }
  }

  type NavItem = { href: string; label: string; icon: typeof LayoutGrid; permission?: string };

  const primaryLinks: NavItem[] = [
    { href: '/', label: t('home'), icon: LayoutGrid },
    { href: '/search', label: t('search'), icon: Search },
    { href: '/collections', label: t('collections'), icon: Shapes },
    { href: '/quran', label: t('quran'), icon: BookOpenText }
  ];

  const governanceLinks = useMemo<NavItem[]>(() => {
    if (!currentUser) return [];
    const perms = new Set(currentUser.permissions);
    const all: NavItem[] = [
      {
        href: '/review/morphology',
        label: ar ? 'مراجعة الصرف' : 'Morphology review',
        icon: ClipboardCheck,
        permission: 'qke.morphology.review.read'
      },
      {
        href: '/admin/morphology/licenses',
        label: ar ? 'تراخيص المصادر' : 'Source licenses',
        icon: Scale,
        permission: 'qke.morphology.license.review'
      },
      {
        href: '/admin/imports',
        label: ar ? 'استيراد المصحف' : 'Quran imports',
        icon: Upload,
        permission: 'qke.quran.import'
      },
      {
        href: '/admin/users',
        label: ar ? 'المستخدمون والأدوار' : 'Users & roles',
        icon: Users,
        permission: 'qke.users.manage'
      }
    ];
    return all.filter((item) => !item.permission || perms.has(item.permission));
  }, [currentUser, ar]);

  const Sep = ar ? ChevronLeft : ChevronRight;
  const pageTitle = routeTitle(pathname, ar);

  function renderNavList(groupLabel: string, items: NavItem[], disablePrefetch = false) {
    return (
      <div className="space-y-1">
        <p className="px-3 pb-1 text-[11px] font-medium text-muted-foreground">{groupLabel}</p>
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
          return (
            <Button
              key={href}
              variant={active ? 'secondary' : 'ghost'}
              size="sm"
              asChild
              className={`h-9 w-full justify-start gap-2.5 px-3 text-sm font-normal ${
                active ? 'bg-accent font-medium text-accent-foreground hover:bg-accent' : 'text-foreground/80'
              }`}
            >
              <Link
                href={href}
                prefetch={disablePrefetch ? false : undefined}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className={`size-4 shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                <span className="truncate">{label}</span>
              </Link>
            </Button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 flex h-[52px] shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setDrawerOpen(true)}
            aria-label={ar ? 'فتح قائمة التنقل' : 'Toggle navigation'}
            className="size-9 shrink-0 lg:hidden"
          >
            <Menu className="size-4" />
          </Button>

          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 whitespace-nowrap text-base font-semibold tracking-tight text-foreground"
          >
            <span className="grid size-7 place-items-center rounded-[var(--radius)] bg-primary text-primary-foreground">
              <BookOpen className="size-4" />
            </span>
            <span>{ar ? 'مِداد' : 'Midad'}</span>
          </Link>

          <Separator orientation="vertical" className="hidden h-4 sm:block" />

          <Breadcrumb className="hidden min-w-0 sm:flex" aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}>
            <BreadcrumbList className="flex-nowrap gap-1.5 text-xs">
              <BreadcrumbItem className="min-w-0">
                <span className="truncate whitespace-nowrap text-muted-foreground">
                  {ar ? 'خادم المعرفة القرآنية' : 'Quranic Cloud'}
                </span>
              </BreadcrumbItem>
              <BreadcrumbSeparator>
                <Sep className="size-3.5 opacity-70" aria-hidden="true" />
              </BreadcrumbSeparator>
              <BreadcrumbItem className="min-w-0">
                <BreadcrumbPage className="truncate whitespace-nowrap font-medium">
                  {pageTitle}
                </BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={dark ? (ar ? 'تفعيل الوضع الفاتح' : 'Switch to light mode') : (ar ? 'تفعيل الوضع الداكن' : 'Switch to dark mode')}
            className="size-8 text-muted-foreground"
          >
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
          <Button variant="outline" size="sm" asChild className="h-8 gap-1.5 px-2.5 text-xs">
            <Link
              href={pathname}
              locale={otherLocale}
              aria-label={otherLocale === 'ar' ? 'التبديل إلى العربية' : 'Switch to English'}
            >
              <Languages className="size-3.5 text-muted-foreground" />
              <span className="hidden sm:inline">{otherLocale === 'ar' ? 'العربية' : 'English'}</span>
            </Link>
          </Button>
          <Separator orientation="vertical" className="mx-0.5 hidden h-5 sm:block" />
          <UserMenu user={currentUser} />
        </div>
      </header>

      <ServiceStatusBanner />

      <div className="flex min-h-0 flex-1">
        <aside
          aria-label={ar ? 'التنقل الجانبي' : 'Sidebar navigation'}
          className="hidden w-[236px] shrink-0 flex-col border-e border-border bg-card/70 px-3 py-5 lg:flex"
        >
          <nav className="space-y-5">
            {renderNavList(ar ? 'الاستكشاف' : 'Explore', primaryLinks)}
            {governanceLinks.length > 0 && (
              <>
                <Separator />
                {renderNavList(ar ? 'المراجعة والحوكمة' : 'Governance', governanceLinks, true)}
              </>
            )}
          </nav>
          <div className="mt-auto space-y-1 pt-4 text-[11px] leading-5 text-muted-foreground">
            <Separator className="mb-3" />
            <p className="font-medium text-foreground/80">{ar ? 'نسخة مستقلة موثقة' : 'Single-instance workspace'}</p>
            <p>{ar ? 'بلا تعدد مستأجرين أو جذور تخمينية.' : 'Evidence-first · single tenant.'}</p>
          </div>
        </aside>

        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetContent
            side={ar ? 'right' : 'left'}
            className="w-[272px] max-w-[82vw] bg-card p-4"
          >
            <SheetHeader className="border-b border-border px-0 pb-3 pt-0">
              <SheetTitle className="flex items-center gap-2 text-sm font-semibold">
                <span className="grid size-6 place-items-center rounded-[var(--radius)] bg-primary text-primary-foreground">
                  <BookOpen className="size-3.5" />
                </span>
                {ar ? 'مِداد' : 'Midad'}
              </SheetTitle>
            </SheetHeader>
            <nav className="space-y-5">
              {renderNavList(ar ? 'الاستكشاف' : 'Explore', primaryLinks)}
              {governanceLinks.length > 0 && (
                <>
                  <Separator />
                  {renderNavList(ar ? 'المراجعة والحوكمة' : 'Governance', governanceLinks, true)}
                </>
              )}
            </nav>
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </div>
      </div>
    </div>
  );
}
