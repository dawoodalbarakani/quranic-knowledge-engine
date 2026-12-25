import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

export type StatusAlertTone = 'info' | 'success' | 'error';

export function StatusAlert({
  tone = 'info',
  title,
  children,
  icon,
  className,
  role
}: {
  tone?: StatusAlertTone;
  title?: ReactNode;
  children?: ReactNode;
  icon?: ReactNode;
  className?: string;
  role?: 'alert' | 'status';
}) {
  const defaultIcon =
    tone === 'error' ? (
      <AlertCircle className="size-4" />
    ) : tone === 'success' ? (
      <CheckCircle2 className="size-4 text-primary" />
    ) : (
      <Info className="size-4 text-primary" />
    );

  return (
    <Alert
      variant={tone === 'error' ? 'destructive' : 'default'}
      role={role ?? (tone === 'error' ? 'alert' : 'status')}
      className={cn(
        tone === 'error' && 'border-destructive/30 bg-destructive/10',
        tone === 'success' && 'border-primary/30 bg-accent text-accent-foreground',
        tone === 'info' && 'border-border bg-card',
        className
      )}
    >
      {icon ?? defaultIcon}
      {title && <AlertTitle>{title}</AlertTitle>}
      {children && (
        <AlertDescription
          className={cn(
            tone === 'success' && 'text-accent-foreground/90',
            tone === 'error' && 'text-destructive'
          )}
        >
          {children}
        </AlertDescription>
      )}
    </Alert>
  );
}
