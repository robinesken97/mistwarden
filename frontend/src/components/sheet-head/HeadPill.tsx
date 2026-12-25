// Added for Mistwarden on 2026-12-25.
/** The pill beside a head's name: a word ("View only"), or a roll mode left on, which a press ends. */

import { X } from 'lucide-react';
import { cn } from '@/utils/cn';
import { INK } from './types';

export interface ModePill {
  label: string;
  onEnd: () => void;
}

const PILL = 'inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold';

export default function HeadPill({ pill }: { pill: string | ModePill }) {
  if (typeof pill === 'string') return <span className={cn(PILL, 'bg-fill text-ink-muted')}><span className={INK}>{pill}</span></span>;
  return (
    <button type="button" aria-label={`Roll mode ${pill.label}, back to Normal`} title="Rolls are Normal again." onClick={pill.onEnd}
      className={cn(PILL, 'pointer-events-auto relative gap-1.5 bg-warning/20 text-warning-ink outline-hidden after:absolute after:-inset-y-2.5 after:inset-x-0 hover:bg-warning/30 focus-visible:outline-2 focus-visible:outline-brand')}>
      <span className={INK}>{pill.label}</span>
      <X className="size-3" aria-hidden="true" />
    </button>
  );
}
