// Added for Mistwarden on 2026-12-22.

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { SKETCH_LINE } from './InkIcon';
import { ON_BRAND } from './types';

const TONE = {
  concentration: 'border-spirit-ink text-spirit-ink',
  harm: 'border-ring-harm text-ring-harm',
  /** Neither helps nor harms (Wild Shape). */
  plain: 'border-ring-plain text-ring-plain',
  /** Held and ready to spend (Inspiration): a filled disc. */
  ready: `border-brand-ink bg-brand-ink ${ON_BRAND}`,
} as const;

interface HeadStateProps {
  label: string;
  tone: keyof typeof TONE;
  onClick?: () => void;
  /** An 18 px symbol. */
  children: ReactNode;
}

/** One of the head's state rings beside the name: a 32 px circle, a button with a 44 by 38 px tap area where it can be pressed, 44 by 44 over a picture, where they stand 8 px apart. */
export default function HeadState({ label, tone, onClick, children }: HeadStateProps) {
  const ring = cn('relative flex size-8 shrink-0 items-center justify-center rounded-full border-[1.5px]', SKETCH_LINE, TONE[tone]);
  return onClick ? (
    <button type="button" aria-label={label} title={`${label}.`} onClick={onClick} className={cn(ring, 'outline-hidden after:absolute after:-inset-x-[3px] after:-inset-y-1.5 in-data-portrait:after:-inset-[0.46875rem] focus-visible:outline-2 focus-visible:outline-brand', tone !== 'ready' && 'hover:bg-fill')}>
      {children}
    </button>
  ) : (
    <span role="img" aria-label={label} title={`${label}.`} className={ring}>{children}</span>
  );
}
