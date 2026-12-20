// Added for Mistwarden on 2026-12-19.
// ============================================
// Press: an entry of a new log form that opens to its dice by a tap anywhere on it. The button lies under the entry's words (a control
// cannot hold the entry's own tooltips), its fill reaches 8 px past them and stays 4 px off the hairlines, as a row's fill does (ui/Row `fill`); an entry of one line still gives a finger 44 px.
// ============================================

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

/** `always`: the dice stand open all the time (?dice=open), so there is nothing to press. */
export default function Press({ label, always, className, children, ...rest }: { label: string; always: boolean; className?: string; children: (open: boolean) => ReactNode } & { [data: `data-${string}`]: string | undefined }) {
  const [open, setOpen] = useState(false);
  const entry = useRef<HTMLDivElement>(null);
  // The newest entry stands at the log's lower edge: opened there its dice would come out of sight.
  useLayoutEffect(() => { if (open) entry.current?.scrollIntoView?.({ block: 'nearest' }); }, [open]);
  return (
    <div {...rest} ref={entry} className={cn('relative', className)}>
      {!always && <button type="button" aria-expanded={open} aria-label={`${label}, ${open ? 'hide' : 'show'} the dice`} onClick={() => setOpen((o) => !o)} className="absolute -inset-x-2 top-1/2 h-[max(calc(100%-.5rem),2.75rem)] -translate-y-1/2 rounded-lg transition-colors hover:bg-fill focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand" />}
      <div className="pointer-events-none relative [&_[tabindex]]:pointer-events-auto [&_button]:pointer-events-auto">{children(always || open)}</div>
    </div>
  );
}
