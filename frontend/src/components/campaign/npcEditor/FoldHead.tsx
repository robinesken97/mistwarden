// Added for Mistwarden on 2026-12-25.
/** A group head that opens and closes: word, chevron, then what the group says while it is shut (sketch zeigen-npc-2). */

import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { BlockHeader } from '@/components/ui/Block';
import { cn } from '@/utils/cn';

export default function FoldHead({ title, value, className, children }: { title: string; value: ReactNode; /** The head's spacing variables where the column around it has a gap of its own. */ className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <>
      <BlockHeader as="h3" tone="sub" size={16} className={cn(className, !open && 'mb-0!')}>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="hit-44 block min-h-0! my-0! rounded-sm text-center select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
          <span className="block [text-box:trim-both_cap_alphabetic]">
            {title}
            {/* The sketch's gaps to the 14 px chevron's box, open and shut: its drawing stands 6 px from the word. */}
            <Chevron aria-hidden="true" strokeWidth={2.75} className={cn('inline-block size-3.5 text-ink-muted align-[calc(.5cap_-_.4375rem)]', open ? 'ml-[2.5px] -mr-[3.5px]' : 'ml-[0.75px]')} />
            {!open && value && <span data-head-value="" className="ml-[2.75px] font-normal text-ink-muted">{value}</span>}
          </span>
        </button>
      </BlockHeader>
      {open && children}
    </>
  );
}
