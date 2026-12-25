import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export function KpiCard({
  title,
  value,
  subtitle,
  icon,
  footer,
  className
}: {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('gap-2 p-5', className)}>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 p-0">
        <CardTitle className="text-xs font-medium text-muted-foreground">{title}</CardTitle>
        {icon && <span className="text-muted-foreground">{icon}</span>}
      </CardHeader>
      <CardContent className="space-y-1 p-0">
        <div className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground">
          {value}
        </div>
        {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        {footer && <div className="pt-2">{footer}</div>}
      </CardContent>
    </Card>
  );
}
