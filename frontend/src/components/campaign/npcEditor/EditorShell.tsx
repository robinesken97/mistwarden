// Added for Mistwarden on 2026-12-25.
/**
 * The token editor's frame (sketch zeigen-npc-2): a floating card where a creature's block stands at the table, a sheet
 * from the bottom on a phone. No backdrop, so the map stays usable; focus moves in on opening and back on closing, and
 * Escape pressed inside it closes it (not one pressed in a window or menu it opened, which close themselves). On the
 * compact layout the browser's Back closes it too, on a phone a press on a bottom tab, whose panel would open under it,
 * and it stands on an on-screen keyboard as the table's sheets do.
 */

import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { dialogOpened, nextOpening } from '@/components/campaign/compact/sheetHistory';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { ABOVE_PHONE_TABS_CLASS, DOCK_FOOT, TABLE_CARD, UNDER_TOP_CARDS } from '@/constants/layout';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';
import { cardMotion, useMotionRef } from '@/components/ui/slideAway';
import { useMediaQuery } from '@/hooks/useMediaQuery';

export default function EditorShell({ name, head, onClose, children }: { name: string; head: ReactNode; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  // As its classes lay it: a phone's sheet, from `sm` on the card at the right.
  const moved = useMotionRef(useMediaQuery('(min-width: 640px)') ? cardMotion.right : cardMotion.below, panel);
  // The map's tools take one column or two, and the open side panel takes the left (tableChromeStore).
  const tools = useTableChrome((s) => s.rail);
  const covered = useTableChrome((s) => s.mapCover.left);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => { if (from && from !== document.body) from.focus({ preventScroll: true }); };
  }, []);
  // Leave a field first, so one that saves when it is left saves its value.
  const leave = () => {
    const at = document.activeElement;
    if (at instanceof HTMLElement && panel.current?.contains(at)) at.blur();
    onClose();
  };
  const compact = useCompactLayout();
  const [opened] = useState(nextOpening);
  const back = useEffectEvent(leave);
  useEffect(() => {
    if (!compact) return undefined;
    const entry = dialogOpened(() => back(), opened);
    return () => entry.release();
  }, [compact, opened]);
  const presses = useTableChrome((s) => s.tabPresses);
  const [before] = useState(presses);
  useEffect(() => { if (presses !== before) back(); }, [presses, before]);
  // Over an iPhone's on-screen keyboard, which Safari lays over the page: the sheet stands on it.
  const keyboard = useKeyboardInset();
  const foot = `max(${DOCK_FOOT}, ${keyboard}px)`;
  const scroll = useScrollMore<HTMLDivElement>(undefined, 'y');
  return (
    <section
      ref={moved}
      role="dialog"
      aria-label={name}
      tabIndex={-1}
      data-token-editor=""
      style={{
        '--ed-left': `${covered}px`,
        '--ed-right': `calc(max(0.5rem, env(safe-area-inset-right)) + ${tools ? `${tools}px + 0.5rem` : '0px'})`,
        ...(keyboard > 0 && { bottom: foot, maxHeight: `calc(100dvh - ${UNDER_TOP_CARDS} - ${foot})` }),
      } as CSSProperties}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || !panel.current?.contains(e.target as Node)) return;
        e.preventDefault();
        leave();
      }}
      className={cn(
        TABLE_CARD,
        'fixed z-45 flex flex-col overflow-hidden text-ink outline-none',
        // Phone: a sheet from below, on the tab card and under the top cards, as the table's own. From the tablet on: a 360 px card at the right, beside the map's tools.
        'left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] max-h-[calc(100dvh-8.875rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]',
        ABOVE_PHONE_TABS_CLASS,
        'sm:left-auto sm:w-90 sm:max-h-none sm:top-[calc(env(safe-area-inset-top)+4.25rem)]',
        'sm:bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+4.125rem)] lg:bottom-[max(0.5rem,env(safe-area-inset-bottom))] sm:right-(--ed-right) sm:max-w-[calc(100vw-var(--ed-left)-var(--ed-right)-0.5rem)]',
      )}
    >
      <span aria-hidden="true" className="flex h-4 shrink-0 items-center justify-center sm:hidden"><span className="h-1 w-9 rounded-full bg-ink/30" /></span>
      <header className="flex shrink-0 items-center gap-3 border-b border-hairline px-[15px] pt-2.5 pb-4 sm:pt-[15px]">{head}</header>
      {/* One column with 12 px between its parts, so a group head stands 28 px under what precedes it (index.css .block-col); 24 under a folded head. 15 px beside the card's 1 px border: the sketch's 16. */}
      <div ref={scroll.ref} className={cn('block-col flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-[15px] pb-[15px] [&>.group-head+.group-head]:mt-3', scrollFade(scroll.more, { axis: 'y' }))}>{children}</div>
    </section>
  );
}
