// Added for Mistwarden on 2026-12-22.
/**
 * The first lines of the head of a sheet or a stat block: the name (with a pill such as "View only"), the type line under
 * it, its parts wrapping whole, and at the right the state rings and buttons. The name's capitals stand at the top of this
 * box, so the card's 16 px of padding is the ink above them. Rings and buttons are centred on name and type line together
 * and overhang them, so they never move the name; a type line too long to stand beside them runs full width under them, and
 * they are centred on the name alone.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { INK, INK_ROW } from './types';

interface HeadNameProps {
  name: string;
  /** "Human", "Paladin 5": one part each. */
  type?: ReactNode[];
  pill?: string;
  /** State rings (and a "+10" pill), then the head's buttons (IconButton ghost size="hit"). */
  rings?: ReactNode;
  buttons?: ReactNode;
}

export default function HeadName({ name, type, pill, rings, buttons }: HeadNameProps) {
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);

  useLayoutEffect(() => {
    const root = box.current!;
    const measure = () => {
      const row = root.querySelector<HTMLElement>('.library-row-parts');
      const slot = root.querySelector<HTMLElement>('[data-head-slot]');
      if (!row || !slot) return setWide(false);
      // The parts' own widths, so the answer is the same in both layouts.
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const need = [...row.children].reduce((sum, part) => sum + (part as HTMLElement).offsetWidth + gap, -gap);
      setWide(need > root.clientWidth - slot.offsetWidth - 8);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(root);
    return () => watch.disconnect();
  }, [type, rings, buttons]);

  const typed = !!type && type.length > 0;
  return (
    <div ref={box} data-head-name className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2">
      <div className="col-start-1 row-start-1 flex min-w-0 items-start gap-2">
        <h2 className={cn('min-w-0 font-body text-2xl leading-[1.875rem] font-bold break-words text-ink', INK)}>{name}</h2>
        {pill && (
          <span className={cn(INK_ROW, 'shrink-0 text-2xl font-bold')}>
            <span className="inline-flex h-6 items-center rounded-full bg-fill px-2.5 text-xs font-semibold text-ink-muted">
              <span className={INK}>{pill}</span>
            </span>
          </span>
        )}
      </div>
      {typed && (
        <div className={cn('parts-line col-start-1 row-start-2 mt-3 text-sm', wide && 'col-span-2')}>
          <p className="library-row-parts">
            {type.map((part, i) => <span key={i}>{part}</span>)}
          </p>
        </div>
      )}
      {(rings || buttons) && (
        // -mr-1.5: the glyph where the sketches draw it, its 32 px fill 10 px from the card's edge.
        <div data-head-slot className={cn(INK_ROW, 'col-start-2 row-start-1 gap-3.5 self-center text-2xl font-bold', typed && !wide && 'row-span-2', !!buttons && '-mr-1.5')}>
          {rings && <span className="flex items-center gap-1.5">{rings}</span>}
          {/* The sketches draw a head button's glyph at 20 px. */}
          {buttons && <span className="flex items-center gap-3 [&_button>svg]:size-5">{buttons}</span>}
        </div>
      )}
    </div>
  );
}
