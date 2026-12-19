// Added for Mistwarden on 2026-12-19.
// ============================================
// DieBox: one rolled die as a box of the dice log (rules §6: 20 px high, the digits 16 px), shared by the dice panel's DiceResult, the sheet's
// roll log (it renders DiceResult) and the target-pick dev page, so the box has one size in every log.
// ============================================

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

// Centred on the digits' cap band (rules §3), not on the line box: the line box put the digits 0.8 px high in Chromium.
const CAP = '[text-box:trim-both_cap_alphabetic]';

/** The border is the caller's: a plain box takes `border border-ink/20`, a marked one (a kept die, a critical) its own `border-2` colour (cn does not merge classes). */
export default function DieBox({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-fill px-u4 font-mono text-base lining-nums text-ink', className)}><span className={CAP}>{children}</span></span>;
}
