import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type StatItem = {
  label: string;
  value: number | string;
};

export function StatStrip({
  items,
  locale,
  ariaLabel,
  className
}: {
  items: StatItem[];
  locale: string;
  ariaLabel?: string;
  className?: string;
}) {
  const numLocale = locale === 'ar' ? 'ar' : 'en';
  return (
    <Card
      aria-label={ariaLabel}
      className={cn(
        'grid gap-px overflow-hidden bg-border p-0',
        items.length === 3 ? 'grid-cols-2 md:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4',
        className
      )}
    >
      {items.map((item, idx) => (
        <div
          key={item.label}
          className={cn(
            'bg-card px-5 py-4',
            items.length === 3 && idx === 2 && 'col-span-2 md:col-span-1'
          )}
        >
          <p className="text-xs text-muted-foreground">{item.label}</p>
          <p className="mt-1.5 font-mono text-2xl font-medium tabular-nums text-foreground">
            {typeof item.value === 'number' ? item.value.toLocaleString(numLocale) : item.value}
          </p>
        </div>
      ))}
    </Card>
  );
}
