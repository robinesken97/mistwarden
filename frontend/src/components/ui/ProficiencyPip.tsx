// Added for Mistwarden on 2026-12-23.
/** The dot of a proficiency mark. `ring` (the stat block editor): a 16 px box, the 10 px dot inside, expertise ringed round it. */

import type { HTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

export type PipLevel = 'none' | 'half' | 'proficient' | 'expertise';

export default function ProficiencyPip({ level, ring = false, className, ...rest }: { level: PipLevel; ring?: boolean } & HTMLAttributes<HTMLSpanElement>) {
  const dot = cn('size-2.5 shrink-0 rounded-full',
    level === 'none' && (ring ? 'shadow-[inset_0_0_0_1.5px] shadow-ink/35' : 'border-[1.5px] border-ink/30'),
    level === 'half' && 'border-[1.5px] border-brand-ink bg-[linear-gradient(90deg,var(--color-brand-ink)_50%,transparent_50%)]',
    level === 'proficient' && 'bg-brand-ink',
    // Ring and dot inside the pip's 10 px, so the ring stands on the content line and the dots keep one column.
    level === 'expertise' && (ring ? 'bg-brand-ink' : 'border-[1.5px] border-brand-ink bg-brand-ink bg-clip-content p-px'));
  if (!ring) return <span {...rest} className={cn(dot, className)} />;
  return (
    <span {...rest} className={cn('grid size-4 shrink-0 place-items-center rounded-full', level === 'expertise' && 'shadow-[inset_0_0_0_1.5px] shadow-brand-ink', className)}>
      <span className={dot} />
    </span>
  );
}
