// Added for Mistwarden on 2026-12-22.

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { SKETCH_LINE } from './InkIcon';
import { ON_BRAND } from './types';

const TONE = {
  concentration: 'border-spirit-ink text-spirit-ink hover:bg-fill',
  harm: 'border-ring-harm text-ring-harm hover:bg-fill',
  /** Held and ready to spend (Heroic Inspiration): a filled disc. */
  ready: `border-brand-ink bg-brand-ink ${ON_BRAND}`,
} as const;

interface HeadStateProps {
  label: string;
  tone: keyof typeof TONE;
  onClick?: () => void;
  /** An 18 px symbol. */
  children: ReactNode;
}

/** One of the head's state rings beside the name: a 32 px circle with a 44 by 38 px tap area. */
export default function HeadState({ label, tone, onClick, children }: HeadStateProps) {
  return (
    <button type="button" aria-label={label} title={`${label}.`} onClick={onClick} className={cn('relative flex size-8 shrink-0 items-center justify-center rounded-full border-[1.5px] outline-hidden after:absolute after:-inset-x-[3px] after:-inset-y-1.5 focus-visible:outline-2 focus-visible:outline-brand', SKETCH_LINE, TONE[tone])}>
      {children}
    </button>
  );
}
