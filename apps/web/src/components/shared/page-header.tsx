import type { ReactNode } from 'react';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  titleClassName,
  className,
  icon
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  titleClassName?: string;
  className?: string;
  icon?: ReactNode;
}) {
  return (
    <header className={cn('space-y-4', className)}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          {eyebrow && (
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              {icon}
              <span>{eyebrow}</span>
            </div>
          )}
          <h1
            className={cn(
              'mt-1 text-2xl font-semibold tracking-tight text-foreground md:text-3xl',
              titleClassName
            )}
          >
            {title}
          </h1>
          {description && (
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <Separator />
    </header>
  );
}
