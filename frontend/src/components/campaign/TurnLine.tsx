import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { CAP } from '@/components/ui/SettingsBlocks';

/** Over the initiative panel's button: who acts, or how hard the fight is, the ring and the words large (Robin 25.12.). `sub`: a muted line under the words. */
export default function TurnLine({ ring, sub, children }: { ring: ReactNode; sub?: ReactNode; children: ReactNode }) {
  return (
    <div data-turn-line="" className="mb-4 flex items-center justify-center gap-3 text-xl font-bold text-warning-ink">
      <span aria-hidden="true" className="shrink-0 rounded-full p-1 [--turn-gap:var(--color-surface)]">{ring}</span>
      {sub ? (
        <span className="flex min-w-0 flex-col gap-3">
          <span className={cn('break-words', CAP)}>{children}</span>
          <span className={cn('text-sm font-normal text-ink-muted', CAP)}>{sub}</span>
        </span>
      ) : <span className={cn('min-w-0 break-words', CAP)}>{children}</span>}
    </div>
  );
}
