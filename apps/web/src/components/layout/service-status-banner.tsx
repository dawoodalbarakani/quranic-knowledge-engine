'use client';

import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useLocale } from 'next-intl';
import { StatusAlert } from '@/components/shared';

export function ServiceStatusBanner() {
  const locale = useLocale();
  const ar = locale === 'ar';
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => {
      void fetch('/v1/health', { cache: 'no-store' })
        .then((res) => {
          if (active) setOffline(!res.ok);
        })
        .catch(() => {
          if (active) setOffline(true);
        });
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  if (!offline) return null;

  return (
    <StatusAlert
      tone="error"
      icon={<WifiOff className="size-4" />}
      className="rounded-none border-x-0 border-t-0 px-4 py-2.5 text-center"
    >
      <p className="w-full text-center text-xs font-medium">
        {ar
          ? 'خدمة البيانات غير متاحة حالياً. قد لا تظهر نتائج البحث أو المجموعات أو طابور المراجعة.'
          : 'The backend API is currently offline. Search, collections, and review workflows may be unavailable.'}
      </p>
    </StatusAlert>
  );
}
