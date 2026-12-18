// Added for Mistwarden on 2026-12-18.
// ============================================
// DcPart: "[target] DC 15" as an inline part of a line (rules §5), moved here from
// the target-pick dev page so the live trigger card reads like the save card.
// ============================================

import { Target } from 'lucide-react';
import { cn } from '@/utils/cn';

/** A 16 px symbol lifted onto the capitals of the line it stands in (Safari 17 has no `cap` unit: .35 em is their middle there). */
export const ICON_ON_CAPS_16 = '[vertical-align:calc(.35em-8px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5rem)]';

/** "[target] DC 15": the DC once, in the head of a cast (Robin 18.12., 05/06c), never in a row. The concentric target is lucide's. */
export default function DcPart({ dc, className }: { dc: number; className?: string }) {
  return (
    <span data-dc="" className={cn('whitespace-nowrap', className)}>
      <Target aria-hidden="true" strokeWidth={1.8} className={cn('mr-1 inline-block size-4', ICON_ON_CAPS_16)} />DC {dc}{/* A real space for readers and copy, out of the layout: the visible gap is the caller's margin. */}<span className="sr-only">{' '}</span>
    </span>
  );
}
