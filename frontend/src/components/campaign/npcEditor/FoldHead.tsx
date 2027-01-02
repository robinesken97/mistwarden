// Added for Mistwarden on 2026-12-25.
/** A group head that opens and closes: word, chevron, then what the group says while it is shut (sketch zeigen-npc-2). */

import Unfold from '@/components/ui/Unfold';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { BlockHeader } from '@/components/ui/Block';
import { cn } from '@/utils/cn';

export default function FoldHead({ title, value, keep = false, className, startOpen = false, children }: { title: string; value: ReactNode; /** The value stays while the group is open (a count). */ keep?: boolean; /** The head's spacing variables where the column around it has a gap of its own. */ className?: string; /** Open from the start. */ startOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  const Chevron = open ? ChevronDown : ChevronRight;
  // The head stays on one line: a summary that does not fit beside the word stands under the head, as a fact line. jsdom measures nothing.
  const words = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const [tight, setTight] = useState<number | null>(null);
  const shown = (keep || !open) && !!value;
  const below = shown && tight === width;
  useLayoutEffect(() => {
    const head = words.current?.closest('.group-head');
    if (!head || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watch.observe(head);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = words.current;
    if (el && shown && !below && el.scrollWidth > el.clientWidth) setTight(width);
  }, [shown, below, width]);
  return (
    <>
      <BlockHeader as="h3" tone="sub" size={16} className={cn('transition-[margin] duration-180 ease-out', className, !open && 'mb-0!')}>
        <button type="button" aria-expanded={open} onClick={() => { setTight(null); setOpen((v) => !v); }} className="hit-44 block max-w-full min-h-0! my-0! rounded-sm text-center select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
          <span ref={words} className={cn('block [text-box:trim-both_cap_alphabetic]', shown && !below && 'whitespace-nowrap')}>
            {title}
            {/* The sketch's gaps to the 14 px chevron's box, open and shut: its drawing stands 6 px from the word. */}
            <Chevron aria-hidden="true" strokeWidth={2.75} className={cn('inline-block size-3.5 text-ink-muted align-[calc(.5cap_-_.4375rem)]', open ? cn('ml-[2.5px]', shown && !below ? 'mr-[1.75px]' : '-mr-[3.5px]') : cn('ml-[0.75px]', (below || !value) && '-mr-[4.5px]'))} />
            {shown && !below && <span data-head-value="" className="ml-[2.75px] font-normal text-ink-muted">{value}</span>}
          </span>
        </button>
      </BlockHeader>
      {below && <p data-head-fact="" className="mt-3 text-center text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{value}</p>}
      <Unfold open={open}>{children}</Unfold>
    </>
  );
}
