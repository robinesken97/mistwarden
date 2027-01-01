// Added for Mistwarden on 2026-12-23.
// What the side panel's lists share (Handouts, Notes): the search line with its "+" and segments, the folder heads, a
// row's "..." and the menu by right click, long press or the context menu key.

import { useState, type InputHTMLAttributes, type ReactNode, useCallback, useRef } from 'react';
import { ChevronDown, ChevronRight, Ellipsis, Search, X, type LucideIcon } from 'lucide-react';
import { BlockHeader } from '@/components/ui/Block';
import { Input } from '@/components/ui/Input';
import Tooltip from '@/components/ui/Tooltip';
import { useLongPress } from '@/hooks/useLongPress';
import { cn } from '@/utils/cn';

/** The chosen segment as the approved sketch fills it. */
export const CHOSEN = 'bg-brand-ink/22 font-semibold text-ink';
export const CAP = '[text-box:trim-both_cap_alphabetic]';
export const MORE = 'grid size-11 shrink-0 place-items-center rounded-[10px] text-ink-secondary hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-fill';
/** A list's "+", a lilac plus on a filled square. */
export const PLUS_BUTTON = 'grid size-11 shrink-0 place-items-center rounded-[10px] bg-fill text-brand-ink hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
/** In the top bar's card, beside rows of 16 px words: its segments' words are as large on a touch screen. */
export const CARD_SEGMENTS = 'pointer-coarse:[&_[role=radio]]:text-[1rem]';
/** The empty list's words. */
export const NONE = 'mx-6 mt-6 text-center text-sm leading-5 text-ink-muted';
export const SEGMENTS = 'mt-3 [&_[role=radio]]:px-0 [&_[role=radio]]:text-sm [&_[role=radio]]:font-semibold pointer-fine:[&_[role=radio]]:h-10 pointer-fine:[&_[role=radio]]:min-h-10';
/** The sketch's scroll fade: over the 24 px under the head and the last 32 px; a row reached by Tab stands clear of it. */
export const LIST_SCROLL = 'px-4 scroll-py-8 [mask-image:linear-gradient(transparent_var(--under-head,0px),#000_calc(var(--under-head,0px)_+_24px),#000_calc(100%_-_32px),transparent)]';

/** The filled search field with its magnifier, and an X once something is typed. */
export function SearchBox({ value, onChange, well = false, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange: (value: string) => void; /** On a page: the black well of every field. */ well?: boolean }) {
  return (
    <div className={cn('relative min-w-0 flex-1 rounded-ui', !well && 'bg-fill')}>
      <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-ink-muted" aria-hidden="true" />
      <Input type="search" {...props} value={value} onChange={(e) => onChange(e.target.value)} className={cn('h-11 border-transparent pl-[37px] text-base [&::-webkit-search-cancel-button]:hidden', !well && 'bg-transparent', value && 'pr-11')} />
      {value && (
        <button type="button" aria-label="Clear the search" onClick={() => onChange('')} className="absolute right-0 top-0 grid size-11 place-items-center rounded-[10px] text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
          <X className="size-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** The line over a list: the search field with its X, what stands beside it, and the segments under it. */
export function ListSearch({ label, value, onChange, buttons, children }: { label: string; value: string; onChange: (value: string) => void; buttons?: ReactNode; children?: ReactNode }) {
  return (
    <div className="shrink-0 border-b border-hairline px-4 pt-6 pb-3">
      <div className="flex gap-2">
        <SearchBox aria-label={label} placeholder={label} value={value} onChange={onChange} />
        {buttons}
      </div>
      {children}
    </div>
  );
}

export interface RowMenuAt {
  /** The `data-menu` of the row or head. */
  key: string;
  rect: { left: number; right: number; top: number; bottom: number };
  from: HTMLElement;
  align: 'left' | 'right';
}

/**
 * The menu of whatever carries `data-menu` (a row, a folder head, a "..."): a press on the "..." opens and closes it,
 * right click, long press and the context menu key open it too. `handlers` go on the list's root; none when off.
 */
export function useRowMenu(enabled = true) {
  const [menu, setMenu] = useState<RowMenuAt | null>(null);
  const openMenu = (from: HTMLElement, at?: { x: number; y: number }) => {
    const key = from.dataset.menu;
    if (!key) return;
    setMenu({
      key, from,
      rect: at ? { left: at.x, right: at.x, top: at.y, bottom: at.y } : from.getBoundingClientRect(),
      align: at ? 'left' : 'right',
    });
  };
  // The same function for the list's whole life, so that a memoised row is not drawn again for it.
  const current = useRef({ menu, openMenu });
  current.current = { menu, openMenu };
  const toggleMenu = useCallback((from: HTMLElement) => (current.current.menu?.key === from.dataset.menu ? setMenu(null) : current.current.openMenu(from)), []);
  const press = useLongPress((at, on) => openMenu(on as HTMLElement, { x: at.clientX, y: at.clientY }), { within: '[data-menu]' });
  const menuTarget = (target: EventTarget) => (target as Element).closest<HTMLElement>('[data-menu]');
  const { takeContextMenu, ...pressHandlers } = press;
  const handlers = enabled ? {
    ...pressHandlers,
    onContextMenu: (e: React.MouseEvent) => {
      if (takeContextMenu(e)) return;
      const from = menuTarget(e.target);
      if (!from) return;
      e.preventDefault();
      openMenu(from, e.button === 2 ? { x: e.clientX, y: e.clientY } : undefined);
    },
    // Safari on a Mac sends no contextmenu for the keyboard's ways in.
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
      const from = menuTarget(e.target);
      if (!from) return;
      e.preventDefault();
      openMenu(from);
    },
  } : {};
  return { menu, setMenu, toggleMenu, handlers };
}

/** A row's "...", which opens the row's menu. */
export function RowMore({ name, menuKey, open, onPress }: { name: string; menuKey: string; open: boolean; onPress: (from: HTMLElement) => void }) {
  return (
    <button
      type="button"
      data-menu={menuKey}
      aria-label={`More for ${name}`}
      title="More."
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(e) => onPress(e.currentTarget)}
      className={MORE}
    >
      <Ellipsis className="size-5" aria-hidden="true" />
    </button>
  );
}

/**
 * A folder's group head: it folds; with a `menuKey` its menu opens by right click or long press, and with `onMenu` (useRowMenu's
 * toggleMenu) by a "..." beside the name as well. A `count` in words of its own takes no `unit`.
 */
export function FolderHead({ title, icon, count, unit, open, menuKey, menuOpen, onMenu, onToggle }: { title: string; icon?: LucideIcon; count?: number | string; unit?: string; open: boolean; menuKey?: string; menuOpen?: boolean; onMenu?: (from: HTMLElement) => void; onToggle: () => void }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  const head = (
    <button
      type="button"
      data-menu={menuKey}
      // The count is set without a space, so the name read from the content would be "Act 12" for "Act 1" with 2.
      aria-label={[title, count !== undefined && (unit ? `${count} ${unit}${count === 1 ? '' : 's'}` : count)].filter(Boolean).join(', ')}
      aria-expanded={open}
      onClick={onToggle}
      // A long name wraps: the button is as tall as its lines, not the 44 px the finger rules give a head's button (hit-44 keeps
      // the tap area), and its tooltip wrapper is a block, or the head's cap trim would count one line.
      className="hit-44 block min-h-0! my-0! rounded-sm text-center select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
    >
      {/* Count and chevron are words of the name: no space before them, so they stay on the line of its last word. */}
      <span className={cn('block', CAP)}>
        {title}
        <span className="whitespace-nowrap">
          {count !== undefined && <span className="ml-2 font-normal text-ink-muted">{count}</span>}
          {/* Centred on the capitals; one margin for both, as the sketch's closed head. */}
          <Chevron strokeWidth={2.75} className="ml-1.5 -mr-0.5 inline-block size-3.5 align-[calc(.5cap_-_.4375rem)]" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
  // Its 44 px take no height in the head.
  const more = menuKey && onMenu ? <span className="-my-4 flex"><RowMore name={title} menuKey={menuKey} open={menuOpen ?? false} onPress={onMenu} /></span> : undefined;
  return (
    <BlockHeader as="h3" tone="sub" size={16} icon={icon} end={more} className={cn(!open && 'mb-0!', menuOpen && 'relative isolate before:absolute before:-inset-x-2 before:top-1/2 before:-z-10 before:-mt-3 before:h-7 before:rounded-lg before:bg-fill')}>
      {menuKey && !onMenu ? <Tooltip className="flex!" side="bottom" content="Right-click for more.">{head}</Tooltip> : head}
    </BlockHeader>
  );
}
