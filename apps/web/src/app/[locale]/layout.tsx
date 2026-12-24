import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { SiteHeader } from '@/components/layout/site-header';
import { SiteFooter } from '@/components/layout/site-footer';
import '../globals.css';

export const metadata: Metadata = {
  title: { default: 'Midad — Quranic Knowledge Engine', template: '%s · Midad' },
  description: 'A multilingual Quranic research and discovery platform.'
};
export function generateStaticParams() { return routing.locales.map((locale) => ({ locale })); }
export default async function LocaleLayout({ children, params }: Readonly<{ children: React.ReactNode; params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const messages = await getMessages();
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  return <html lang={locale} dir={dir} suppressHydrationWarning><body><NextIntlClientProvider messages={messages}><SiteHeader /><main className="min-h-[65vh]">{children}</main><SiteFooter /></NextIntlClientProvider></body></html>;
}
