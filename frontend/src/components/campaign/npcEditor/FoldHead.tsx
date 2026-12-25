// Added for Mistwarden on 2026-12-25.
/** A group head that opens and closes: word, chevron, then what the group says while it is shut (sketch zeigen-npc-2). */

import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { BlockHeader } from '@/components/ui/Block';
import { cn } from '@/utils/cn';

export default function FoldHead({ title, value, children }: { title: string; value: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <>
      <BlockHeader as="h3" tone="sub" size={16} className={cn(!open && 'mb-0!')}>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="hit-44 block min-h-0! my-0! rounded-sm text-center select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
          <span className="block [text-box:trim-both_cap_alphabetic]">
            {title}
            <Chevron aria-hidden="true" strokeWidth={2.75} className="ml-1.5 inline-block size-3.5 text-ink-muted align-[calc(.5cap_-_.4375rem)]" />
            {!open && value && <span className="ml-1.5 font-normal text-ink-muted">{value}</span>}
          </span>
        </button>
      </BlockHeader>
      {open && children}
    </>
  );
}
