import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans_Arabic, Noto_Naskh_Arabic } from 'next/font/google';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { CloudShell } from '@/components/layout/cloud-shell';
import { DirectionProvider } from '@/components/ui/direction';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getCurrentUser } from '@/lib/qke-current-user';
import '../globals.css';

const ibmPlexSansArabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-plex-sans-arabic',
  display: 'swap'
});

const notoNaskhArabic = Noto_Naskh_Arabic({
  subsets: ['arabic'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-naskh-arabic',
  display: 'swap'
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-ibm-plex-mono',
  display: 'swap'
});

export async function generateMetadata({
  params
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const ar = locale === 'ar';
  return {
    title: {
      default: ar ? 'مِداد — محرك المعرفة القرآنية' : 'Midad — Quranic Knowledge Engine',
      template: ar ? '%s · مِداد' : '%s · Midad'
    },
    description: ar
      ? 'منصة سحابية موثقة للبحث القرآني ومراجعة التحليلات الصرفية وحوكمة تراخيص المصادر.'
      : 'A single-tenant Quranic knowledge cloud for evidence-first search, morphology review, and license governance.'
  };
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params
}: Readonly<{ children: React.ReactNode; params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const [messages, cookieStore, currentUser] = await Promise.all([
    getMessages(),
    cookies(),
    getCurrentUser()
  ]);
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const isDark = cookieStore.get('qke_theme')?.value === 'dark';
  const sidebarCookie = cookieStore.get('sidebar_state')?.value;
  const defaultSidebarOpen = sidebarCookie !== 'false';

  return (
    <html
      lang={locale}
      dir={dir}
      data-scroll-behavior="smooth"
      className={`${ibmPlexSansArabic.variable} ${notoNaskhArabic.variable} ${ibmPlexMono.variable}${isDark ? ' dark' : ''}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <NextIntlClientProvider messages={messages}>
          <DirectionProvider dir={dir}>
            <TooltipProvider>
              <CloudShell currentUser={currentUser} defaultSidebarOpen={defaultSidebarOpen}>
                {children}
              </CloudShell>
            </TooltipProvider>
          </DirectionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
