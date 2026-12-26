'use client';

import { FileQuestion, Home } from 'lucide-react';
import { useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

export default function NotFound() {
  const locale = useLocale();
  const ar = locale === 'ar';

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-4">
      <Card className="w-full max-w-md text-center fluent-card">
        <CardHeader className="space-y-3">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <FileQuestion className="size-6" />
          </div>
          <CardTitle className="text-xl font-semibold">
            {ar ? 'الصفحة غير موجودة (404)' : 'Page Not Found (404)'}
          </CardTitle>
          <CardDescription>
            {ar
              ? 'عذراً، الصفحة التي تبحث عنها غير موجودة أو تم نقلها.'
              : 'Sorry, the page you are looking for does not exist or has been moved.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          {ar ? 'تحقق من الرابط أو عودة إلى الصفحة الرئيسية لمواصلة الاستكشاف.' : 'Check the URL or return home to continue exploring.'}
        </CardContent>
        <CardFooter className="flex justify-center pb-6">
          <Button asChild className="gap-2">
            <Link href="/">
              <Home className="size-4" />
              <span>{ar ? 'العودة للرئيسية' : 'Return home'}</span>
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
