// Added for Mistwarden on 2026-12-22.
/**
 * The first lines of the head of a sheet or a stat block: the name (with a pill such as "View only"), the type line under
 * it, its parts wrapping whole, and at the right the state rings and buttons. As the sketches draw it: the box is at least
 * 44 px high with name and type line centred in it, the owner gives 12 px of padding above. Rings and buttons are centred on name and type line together
 * and overhang them, so they never move the name; a type line too long to stand beside them runs full width under a 44 px
 * line of the name, and they are centred on the name alone. A stat block's sketch wraps beside them instead and ends the type line 10 px short.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Gamepad2 } from 'lucide-react';
import { cn } from '@/utils/cn';
import { creatureParts, identityParts, type Identity } from '@/components/campaign/identityParts';
import { INK, INK_ROW } from './types';

import HeadPill, { type ModePill } from './HeadPill';
import { SKETCH_LINE } from './InkIcon';

interface HeadNameProps {
  name: string;
  /** "Human", "Paladin 5": one part each. */
  type?: string[];
  /** A character's line with its symbols, in place of `type`. */
  identity?: Identity;
  pill?: string | ModePill;
  /** State rings (and a "+10" pill), then the head's buttons (IconButton ghost size="hit"). */
  rings?: ReactNode;
  buttons?: ReactNode;
  /** A stat block: its sketch wraps a long type line beside the rings and buttons, never under them. */
  creature?: boolean;
  /** A creature's token ring, left of the name and its type line. */
  leading?: ReactNode;
  /** One quiet sentence under the type line: who plays the sheet besides its owner. */
  note?: string;
}

export default function HeadName({ name, type, identity, pill, rings, buttons, creature, leading, note }: HeadNameProps) {
  const box = useRef<HTMLDivElement>(null);
  const parts = identity ? identityParts(identity) : creatureParts(type ?? []);
  const [wide, setWide] = useState(false);

  useLayoutEffect(() => {
    const root = box.current!;
    const measure = () => {
      const row = root.querySelector<HTMLElement>('.library-row-parts');
      const slot = root.querySelector<HTMLElement>('[data-head-slot]');
      if (!row || !slot) return setWide(false);
      // The parts' own widths, so the answer is the same in both layouts.
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      // The row's negative margin hides the first part's separator padding.
      const need = [...row.children].reduce((sum, part) => sum + (part as HTMLElement).offsetWidth + gap, -gap + (parseFloat(getComputedStyle(row).marginLeft) || 0));
      setWide(need > root.clientWidth - slot.offsetWidth - 8);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(root);
    // The panel's fold button comes into the slot after the first measure.
    const slot = root.querySelector('[data-head-slot]');
    if (slot) watch.observe(slot);
    return () => watch.disconnect();
  }, [type, identity, rings, buttons]);

  const typed = parts.length > 0;
  // Nothing but the name in the whole head: 16 px of ink above and below it, the owner gives 12 of the upper ones.
  const bare = !typed && !rings && !buttons;
  const head = (
    // Under a sheet's grip (DesktopTable) the name hangs from the top, so its capitals keep their 16 px from the grip's bar.
    // Wrapped under the rings, the type line stays 12 px under the name: the rings overhang the name's capitals, 16 px from the top.
    <div ref={box} data-head-name className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-2', wide && !creature ? 'pt-1 pb-[0.15625rem]' : cn('min-h-11 content-center', !creature && 'in-data-dock-size:not-in-data-portrait:content-start in-data-dock-size:not-in-data-portrait:pt-1'), bare && 'only:min-h-0 only:pt-1 only:pb-4', !!rings && 'in-data-portrait:content-start in-data-portrait:pt-[0.1640625rem]',
      // Over a picture a type line too long to stand beside the rings begins 8 px under them, on a phone too, where they stand lower.
      !!rings && wide && !creature && 'in-data-portrait:grid-rows-[minmax(calc(var(--ring-row)+0.5859375rem),auto)_auto]')}>
      <div className={cn('col-start-1 row-start-1 flex min-w-0 items-start gap-2 self-center', !!rings && 'in-data-portrait:self-start')}>
        <h2 className={cn('min-w-0 font-body text-2xl leading-[1.875rem] font-bold break-words text-ink', INK)}>{name}</h2>
        {pill && (
          <span className={cn(INK_ROW, 'shrink-0 text-2xl font-bold')}>
            <HeadPill pill={pill} />
          </span>
        )}
      </div>
      {typed && (
        <div className={cn('parts-line col-start-1 row-start-2 text-sm [--row-l2:.625rem]', creature ? 'mt-[0.7578125rem]' : 'mt-3', creature && '[&_.library-row-parts]:w-[calc(100%+0.4375rem)]!', wide && !creature && 'col-span-2')}>
          <p className="library-row-parts">
            {parts.map((part, i) => <span key={i}>{part}</span>)}
          </p>
        </div>
      )}
      {note && (
        <p className="col-span-2 col-start-1 row-start-3 mt-3 mb-0.5 flex items-center gap-[0.28125rem] text-sm text-ink-muted">
          <Gamepad2 aria-hidden="true" className="-my-1 size-4.5 shrink-0" /><span className="[text-box:trim-both_cap_alphabetic]">{note}</span>
        </p>
      )}
      {(rings || buttons) && (
        // -mr-1.5: the glyph where the sketches draw it, its 32 px fill 10 px from the card's edge.
        <div data-head-slot className={cn(INK_ROW, 'col-start-2 row-start-1 self-center text-2xl font-bold', creature ? 'gap-2.5' : 'gap-3.5', typed && (creature || !wide) && 'row-span-2', !!buttons && '-mr-1.5',
          // Over a picture they stand on one grid with the buttons above them (TokenPortrait --ring-row).
          !!rings && 'in-data-portrait:relative in-data-portrait:top-[calc(var(--ring-row)-0.1640625rem)] in-data-portrait:h-0 in-data-portrait:self-start')}>
          {rings && <span className="flex items-center gap-1.5 in-data-portrait:gap-2">{rings}</span>}
          {/* 20 px glyph, 32 px fill, 44 px to press (IconButton size hit): a 44 px fill stood in the type line under it, 28 px where that line runs under the button.
              The margin keeps the 32 px of width: the slot's width decides `wide`, so `wide` must not change it, or the two answers swap in every frame. */}
          {buttons && <span className={cn('flex items-center gap-4 [&_button]:rounded-[0.625rem]! [&_button>svg]:size-5', wide && !creature && '[&_button]:mx-0.5 [&_button]:size-7!', SKETCH_LINE)}>{buttons}</span>}
        </div>
      )}
    </div>
  );
  return leading ? <div className="flex items-center gap-3">{leading}<div className="min-w-0 flex-1">{head}</div></div> : head;
}
