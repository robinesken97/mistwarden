// Added for Mistwarden on 2026-12-25.
/**
 * The token editor's frame (sketch zeigen-npc-2): a floating card where a creature's block stands at the table, a sheet
 * from the bottom on a phone. No backdrop, so the map stays usable; focus moves in on opening and back on closing, and
 * Escape pressed inside it closes it (not one pressed in a window or menu it opened, which close themselves).
 */

import { useEffect, useRef, type ReactNode } from 'react';
import { TABLE_CARD } from '@/constants/layout';
import { cn } from '@/utils/cn';

export default function EditorShell({ name, head, onClose, children }: { name: string; head: ReactNode; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => { if (from && from !== document.body) from.focus({ preventScroll: true }); };
  }, []);
  return (
    <section
      ref={panel}
      role="dialog"
      aria-label={name}
      tabIndex={-1}
      data-token-editor=""
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || !panel.current?.contains(e.target as Node)) return;
        e.preventDefault();
        // Leave a field first, so one that saves when it is left saves its value.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        onClose();
      }}
      className={cn(
        TABLE_CARD,
        'fixed z-45 flex flex-col overflow-hidden text-ink outline-none',
        // Phone: a sheet from the bottom edge. From the tablet on: a 360 px card at the right, beside the rail from 1024 px.
        'inset-x-0 bottom-0 max-h-[85dvh] rounded-b-none pb-[env(safe-area-inset-bottom)]',
        'sm:left-auto sm:w-90 sm:max-h-none sm:rounded-b-2xl sm:pb-0 sm:top-[calc(env(safe-area-inset-top)+4.25rem)] sm:right-[max(0.5rem,env(safe-area-inset-right))]',
        'sm:bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+4.125rem)] lg:bottom-[max(0.5rem,env(safe-area-inset-bottom))] lg:right-[calc(max(0.5rem,env(safe-area-inset-right))+3.875rem)]',
      )}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-hairline px-[15px] pt-[15px] pb-4">{head}</header>
      {/* One column with 12 px between its parts, so a group head stands 28 px under what precedes it (index.css .block-col); 24 under a folded head. 15 px beside the card's 1 px border: the sketch's 16. */}
      <div className="block-col flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-[15px] pb-[15px] [&>.group-head+.group-head]:mt-3">{children}</div>
    </section>
  );
}
