import { Fragment, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { MENU_ROW_CLASSES, moveFocus, submenuRows, type MenuCommand, type MenuItem } from '@/components/ui/menu';
import { menuMotion, useMotionRef } from '@/components/ui/slideAway';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';

/**
 * The rows of a menu opened on the map, the token menu and the door menu, as
 * the popover at the pointer draws them, in the look of the app's open menu
 * (SheetMenu, Select): a symbol and a word, hairlines between groups, a check
 * on what is on. A submenu opens beside its row with a mouse and in place
 * under it on a touch screen; the arrow keys open and close it.
 * The popover around them keeps its own placement, closing and focus; these
 * are its children, so a menu built as data draws as it always has.
 */
interface MapMenuRowsProps {
  items: MenuItem[];
  /** Closes the menu: called as a command is pressed, before it runs, unless it keeps the menu open. */
  onClose: () => void;
  /** The command whose submenu is open, by id. */
  openSubmenu?: string | null;
  onToggleSubmenu?: (id: string) => void;
  /** A submenu opens in place under its row with a mouse too: the popover scrolls (a low window), which would cut off a box beside it. */
  inline?: boolean;
}

/** The popover the rows stand in: the sheet's "..." menu's box. */
export const MAP_MENU_BOX = 'flex flex-col rounded-xl border border-float-edge bg-surface p-1 text-ink shadow-[0_12px_32px_rgb(0_0_0/.6)]';

/** Words centred on their cap height. */
const CAP = '[text-box:trim-both_cap_alphabetic]';
const ROW = 'flex w-full min-h-8 flex-none items-center gap-3 rounded-lg px-3 py-1.5 text-left text-base leading-5 outline-none'
  + ' hover:bg-fill focus-visible:bg-fill pointer-coarse:min-h-11 disabled:opacity-50';

/** A submenu's box beside its row: flipped to the left, and moved up, where the screen has no room. */
function Flyout({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const moved = useMotionRef(menuMotion, ref);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const at = box.getBoundingClientRect();
    if (at.right > window.innerWidth - 8) {
      Object.assign(box.style, { left: 'auto', right: '100%', marginLeft: '0', marginRight: '0.5rem' });
      box.dataset.side = 'left';
    }
    const over = at.bottom - (window.innerHeight - 8);
    if (over > 0) box.style.marginTop = `${-Math.min(over, at.top - 8)}px`;
  }, []);
  return (
    <div ref={moved} data-side="right" role="menu" aria-label={label} data-submenu="" className={cn(MAP_MENU_BOX, 'absolute -top-[5px] left-full z-10 ml-2 max-h-[calc(100dvh-1rem)] w-56 overflow-y-auto overscroll-contain')}>
      {children}
    </div>
  );
}

/** The arrows within a flyout stay in it; Escape and ArrowLeft go on. */
function walk(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  moveFocus(e);
  e.stopPropagation();
}

export default function MapMenuRows({ items, onClose, openSubmenu = null, onToggleSubmenu, inline = false }: MapMenuRowsProps) {
  const touch = useCoarsePointer();
  const coarse = touch || inline;

  const row = (item: MenuCommand) => {
    const Icon = item.icon;
    const opens = item.children !== undefined;
    const open = opens && openSubmenu === item.id;
    const busy = !opens && item.busy?.active;
    // ArrowRight opens the submenu and steps into it; ArrowLeft is the submenu's own.
    const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
      if (!opens || e.key !== 'ArrowRight') return;
      e.preventDefault();
      const button = e.currentTarget;
      if (!open) onToggleSubmenu?.(item.id);
      requestAnimationFrame(() => button.parentElement?.querySelector<HTMLButtonElement>('[data-submenu] button')?.focus());
    };
    return (
      <button
        type="button"
        role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-haspopup={opens ? 'menu' : undefined}
        className={cn(ROW, item.tone === 'danger' && 'text-danger-ink', open && 'bg-fill')}
        title={item.title}
        disabled={busy || item.disabled}
        aria-checked={item.checked}
        aria-expanded={opens ? open : undefined}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          if (item.children) {
            e.stopPropagation();
            onToggleSubmenu?.(item.id);
            return;
          }
          if (!item.keepsOpen) onClose();
          item.run();
        }}
      >
        {Icon && <Icon className={cn('size-4.5 shrink-0', item.tone !== 'danger' && 'text-ink-muted')} aria-hidden="true" />}
        <span className={cn(CAP, 'min-w-0 flex-1')}>{busy ? item.busy?.label : item.label}</span>
        {item.value !== undefined && <span className={cn(CAP, 'shrink-0 text-sm text-ink-muted')}>{item.value}</span>}
        {item.checked && <Check className="size-4 shrink-0 text-brand-ink" aria-hidden="true" />}
        {opens && <ChevronRight className={cn('size-4 shrink-0 text-ink-muted', coarse && open && 'rotate-90')} aria-hidden="true" />}
      </button>
    );
  };

  return (
    <>
      {items.map((item) => {
        switch (item.kind) {
          case 'separator':
            return <div key={item.id} role="separator" className={cn(MENU_ROW_CLASSES.separator, 'flex-none')} />;
          case 'heading': {
            const Icon = item.icon;
            return (
              <p key={item.id} className="mb-1 flex flex-none select-none items-center gap-3 border-b border-hairline px-3 pt-2 pb-3 text-base font-semibold leading-5">
                {Icon && <Icon className="size-4.5 shrink-0 text-brand-ink" aria-hidden="true" />}
                <span className={CAP}>{item.label}</span>
              </p>
            );
          }
          case 'text':
            return <p key={item.id} className={MENU_ROW_CLASSES.text}>{item.label}</p>;
          // A choice stands in the character menu alone (ui/menu).
          case 'choice':
            return null;
          case 'command': {
            if (!item.children) return <Fragment key={item.id}>{row(item)}</Fragment>;
            const inside = item.busy?.active
              ? <p className="px-3 py-2 text-sm text-ink-muted">{item.busy.label}</p>
              : <MapMenuRows items={submenuRows(item.children)} onClose={onClose} />;
            // ArrowLeft in the submenu shuts it and goes back to its row.
            const back = (e: KeyboardEvent<HTMLDivElement>) => {
              if (e.key !== 'ArrowLeft' || openSubmenu !== item.id) return;
              e.preventDefault();
              e.currentTarget.querySelector<HTMLButtonElement>(':scope > button')?.focus();
              onToggleSubmenu?.(item.id);
            };
            return (
              <div key={item.id} className="relative flex flex-none flex-col" onKeyDown={back}>
                {row(item)}
                {openSubmenu === item.id && (coarse
                  ? <div role="menu" aria-label={item.label} data-submenu="" className="ml-4 flex flex-col border-l border-hairline pl-1">{inside}</div>
                  : <Flyout label={item.label}><div className="contents" onKeyDown={walk}>{inside}</div></Flyout>)}
              </div>
            );
          }
        }
      })}
    </>
  );
}
