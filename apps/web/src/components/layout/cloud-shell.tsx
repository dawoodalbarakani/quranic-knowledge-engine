'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BookOpen,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Database,
  Languages,
  LayoutGrid,
  Moon,
  Plug,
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
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger
} from '@/components/ui/sidebar';
import { CommandMenu } from '@/components/layout/command-menu';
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
  if (pathname.startsWith('/admin/collections')) return ar ? 'إدارة الأنماط' : 'Manage Patterns';
  if (pathname.startsWith('/admin/imports')) return ar ? 'استيراد المصحف' : 'Quran Imports';
  if (pathname.startsWith('/admin/mcp')) return ar ? 'خادم MCP' : 'MCP Server';
  if (pathname.startsWith('/admin/database')) return ar ? 'قاعدة البيانات' : 'Database';
  if (pathname.startsWith('/admin/users')) return ar ? 'المستخدمون والأدوار' : 'Users & Roles';
  if (pathname.startsWith('/words')) return ar ? 'تحليل الكلمة' : 'Word Analysis';
  if (pathname.startsWith('/roots')) return ar ? 'استكشاف الجذر' : 'Root Explorer';
  return ar ? 'مساحة العمل' : 'Workspace';
}

type NavItem = { href: string; label: string; icon: typeof LayoutGrid; permission?: string };

export function CloudShell({
  children,
  currentUser = null,
  defaultSidebarOpen = true
}: {
  children: ReactNode;
  currentUser?: CurrentUserSummary | null;
  defaultSidebarOpen?: boolean;
}) {
  const t = useTranslations('navigation');
  const locale = useLocale();
  const ar = locale === 'ar';
  const pathname = usePathname();
  const otherLocale = ar ? 'en' : 'ar';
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
        href: '/admin/collections',
        label: ar ? 'إدارة الأنماط' : 'Manage patterns',
        icon: Shapes,
        permission: 'qke.morphology.review.decide'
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
        href: '/admin/mcp',
        label: ar ? 'خادم MCP والوكلاء' : 'MCP & AI Agents',
        icon: Plug,
        permission: 'qke.mcp.manage'
      },
      {
        href: '/admin/database',
        label: ar ? 'قاعدة البيانات' : 'Database',
        icon: Database,
        permission: 'qke.mcp.manage'
      },
      {
        href: '/admin/users',
        label: ar ? 'المستخدمون والأدوار' : 'Users & roles',
        icon: Users,
        permission: 'qke.users.manage'
      }
    ];
    return all.filter((item) => {
      if (item.href === '/admin/collections') {
        return perms.has('qke.quran.import') || perms.has('qke.morphology.review.decide');
      }
      if (item.href === '/admin/mcp' || item.href === '/admin/database') {
        return perms.has('qke.mcp.manage') || perms.has('qke.users.manage');
      }
      return !item.permission || perms.has(item.permission);
    });
  }, [currentUser, ar]);

  const Sep = ar ? ChevronLeft : ChevronRight;
  const pageTitle = routeTitle(pathname, ar);

  function renderMenu(items: NavItem[], disablePrefetch = false) {
    return (
      <SidebarMenu>
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
          return (
            <SidebarMenuItem key={href}>
              <SidebarMenuButton asChild isActive={active} tooltip={label}>
                <Link
                  href={href}
                  prefetch={disablePrefetch ? false : undefined}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon />
                  <span>{label}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    );
  }

  return (
    <SidebarProvider defaultOpen={defaultSidebarOpen}>
      <Sidebar
        side={ar ? 'right' : 'left'}
        collapsible="icon"
        aria-label={ar ? 'التنقل الجانبي' : 'Sidebar navigation'}
      >
        <SidebarHeader className="h-[52px] justify-center border-b border-sidebar-border px-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild tooltip={ar ? 'مِداد' : 'Midad'}>
                <Link href="/" className="font-semibold tracking-tight">
                  <span className="grid size-7 shrink-0 place-items-center rounded-[var(--radius)] bg-primary text-primary-foreground">
                    <BookOpen className="size-4" />
                  </span>
                  <div className="grid flex-1 text-start text-sm leading-tight">
                    <span className="truncate font-semibold">{ar ? 'مِداد' : 'Midad'}</span>
                    <span className="truncate text-[11px] font-normal text-muted-foreground">
                      {ar ? 'خادم المعرفة القرآنية' : 'Quranic Cloud'}
                    </span>
                  </div>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>{ar ? 'الاستكشاف' : 'Explore'}</SidebarGroupLabel>
            <SidebarGroupContent>{renderMenu(primaryLinks)}</SidebarGroupContent>
          </SidebarGroup>

          {governanceLinks.length > 0 && (
            <>
              <SidebarSeparator />
              <SidebarGroup>
                <SidebarGroupLabel>{ar ? 'المراجعة والحوكمة' : 'Governance'}</SidebarGroupLabel>
                <SidebarGroupContent>{renderMenu(governanceLinks, true)}</SidebarGroupContent>
              </SidebarGroup>
            </>
          )}
        </SidebarContent>

        <SidebarFooter className="border-t border-sidebar-border p-3 group-data-[collapsible=icon]:hidden">
          <p className="text-[11px] font-medium text-sidebar-foreground/90">
            {ar ? 'نسخة مستقلة موثقة' : 'Single-instance workspace'}
          </p>
          <p className="text-[11px] leading-4 text-muted-foreground">
            {ar ? 'بلا تعدد مستأجرين أو جذور تخمينية.' : 'Evidence-first · single tenant.'}
          </p>
        </SidebarFooter>

        <SidebarRail />
      </Sidebar>

      <SidebarInset className="min-w-0 bg-background">
        <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-border bg-card/95 px-3 backdrop-blur-sm sm:px-4">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <SidebarTrigger
              className="size-8 shrink-0"
              aria-label={ar ? 'طي أو توسيع الشريط الجانبي' : 'Toggle sidebar'}
            />
            <Separator orientation="vertical" className="hidden h-4 sm:block" />
            <Breadcrumb className="hidden min-w-0 sm:flex" aria-label={ar ? 'مسار الصفحة' : 'Breadcrumb'}>
              <BreadcrumbList className="flex-nowrap gap-1.5 text-xs">
                <BreadcrumbItem className="min-w-0">
                  <span className="truncate whitespace-nowrap text-muted-foreground">
                    {ar ? 'مِداد' : 'Midad'}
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

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <CommandMenu user={currentUser} dark={dark} onToggleTheme={toggleTheme} />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={
                dark
                  ? ar
                    ? 'تفعيل الوضع الفاتح'
                    : 'Switch to light mode'
                  : ar
                    ? 'تفعيل الوضع الداكن'
                    : 'Switch to dark mode'
              }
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
                <span className="hidden lg:inline">{otherLocale === 'ar' ? 'العربية' : 'English'}</span>
              </Link>
            </Button>
            <Separator orientation="vertical" className="mx-0.5 hidden h-5 sm:block" />
            <UserMenu user={currentUser} />
          </div>
        </header>

        <ServiceStatusBanner />

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1">{children}</div>
          <SiteFooter />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
