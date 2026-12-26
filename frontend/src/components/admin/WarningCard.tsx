import type { HTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

/** Administration's one warning: a framed card with its symbol, a red sentence and what to do about it. */
export default function WarningCard({ icon: Icon, title, children, className, ...props }: { icon: LucideIcon; title: ReactNode; children: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, 'title'>) {
  return (
    <div className={cn('flex gap-3 rounded-ui border border-danger/50 bg-fill px-4 py-4', className)} {...props}>
      <Icon className="size-5 shrink-0 text-danger-ink" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-danger-ink">{title}</p>
        <p className="mt-2 text-sm text-ink-muted">{children}</p>
      </div>
    </div>
  );
}
