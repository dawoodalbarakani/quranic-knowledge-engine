import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/shared/empty-state';

export function AccessDeniedCard({
  icon,
  title,
  description,
  actions
}: {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <main className="container-shell py-16">
      <Card className="mx-auto max-w-xl p-6">
        <EmptyState
          className="min-h-40 py-6"
          icon={icon}
          title={title}
          description={description}
          actions={actions}
        />
      </Card>
    </main>
  );
}
