// Added for Mistwarden on 2026-12-06.
// ============================================
// LibraryScroll and LibraryActions: what every Library tab shares under its
// header and search row
//
// LibraryScroll is the one area that scrolls under the search row: the
// filters, any open import, and the list, so scrolling down gives the list
// the panel's whole height. Past one screen down, a round Back to top button
// shows at its bottom right; the area keeps room under its last row so the
// button never covers it. Only the area scrolls: a sheet moves by its handle
// alone (compact/BottomSheet.tsx, DesktopTable's grip).
//
// LibraryActions are the search row's "+" and import buttons, on every
// Library tab and on Scenes: "+" makes one directly; the import starts a
// tab's one import, or opens a menu of several (ScenesMenu, the house
// popover). Each is left out where the reader may do none of it.
// ============================================

import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { ArrowUp, Plus, Upload } from 'lucide-react';
import IconButton from '@/components/ui/IconButton';
import ScenesMenu from './ScenesMenu';
import type { MenuAction } from '@/components/ui/menu';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { cn } from '@/utils/cn';

/** The round button's drawn size and the room kept under the last row for it. */
const BACK_TO_TOP =
  'touch-target absolute right-3 bottom-3 z-10 inline-flex size-11 items-center justify-center rounded-full border border-ink/20 ' +
  'bg-surface text-ink shadow-md hover:bg-brand/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

export const LibraryScroll = forwardRef<HTMLDivElement | null, { children: ReactNode; className?: string }>(function LibraryScroll(
  { children, className },
  ref,
) {
  const area = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => area.current as HTMLDivElement);
  const [away, setAway] = useState(false);
  const reduced = useReducedMotion();
  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={area}
        data-library-scroll
        onScroll={(e) => setAway(e.currentTarget.scrollTop > e.currentTarget.clientHeight)}
        className={cn('h-full overflow-y-auto overscroll-contain', className, 'pb-16')}
      >
        {children}
      </div>
      {away && (
        <button
          type="button"
          aria-label="Back to top"
          title="Back to top"
          onClick={() => area.current?.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })}
          className={BACK_TO_TOP}
        >
          <ArrowUp className="size-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
});

/** The import button when it opens a menu: drawn as IconButton is, as tall as the search field beside it. */
const IMPORT_MENU_BUTTON =
  'touch-hit inline-flex shrink-0 items-center justify-center self-stretch w-[38px] pointer-coarse:w-11 rounded-[10px] border ' +
  'border-ink/20 text-warm-gray hover:bg-warm-amber/10 hover:text-accent-ink aria-expanded:border-brand aria-expanded:bg-brand/15 aria-expanded:text-brand-ink';
/** As tall as the search field beside it (its row stretches it), as the sort button is. */
const STRETCH = 'h-auto! w-[38px]! self-stretch pointer-coarse:w-11!';

/** What the "+" makes; `run` gets the button, for a form that hands focus back to it. */
export interface LibraryAdd {
  label: string;
  run: (button: HTMLButtonElement) => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

/**
 * The search row's buttons: "+" makes one directly, and the import starts
 * the tab's one import directly or, with several, opens a menu of them.
 * Each is left out where the reader may do none of it.
 */
export function LibraryActions({ add, imports = [] }: { add?: LibraryAdd; imports?: MenuAction[] }) {
  const [one] = imports;
  return (
    <>
      {add && <IconButton ref={add.buttonRef} icon={Plus} label={add.label} title={add.label} onClick={(e) => add.run(e.currentTarget)} className={STRETCH} />}
      {imports.length === 1 && (
        <IconButton
          icon={Upload}
          label={one.busy?.active ? one.busy.label : one.label}
          title={one.title ?? one.label}
          disabled={one.busy?.active}
          onClick={one.run}
          className={STRETCH}
        />
      )}
      {imports.length > 1 && (
        <ScenesMenu label="Import" title="Import" items={imports} buttonClassName={IMPORT_MENU_BUTTON}>
          <Upload className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
        </ScenesMenu>
      )}
    </>
  );
}
