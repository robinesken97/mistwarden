// ============================================
// ScenesMenu: a button that opens a menu of the Scenes panel (a card's ⋯,
// Create scene)
//
// The rows are MenuItems (components/ui/menu.ts), drawn as a popover under
// the button with a mouse, 240 px wide, flipped up where the screen has no
// room below, a submenu's choices in a second list beside it; and as an
// action sheet (compact/ActionSheet.tsx) on a touch screen or a compact
// layout, a submenu's choices replacing the rows with a row back. A command
// that is `busy` is drawn disabled with its busy label, which says why.
// With `opened` there is no button: the caller mounts the menu while it is open
// (a right click, a long press, the context menu key, a row's own "...").
// ============================================

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, useImperativeHandle, type Ref } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { moveFocus, type MenuItem, type MenuSubmenu } from '@/components/ui/menu';
import ActionSheet from '@/components/campaign/compact/ActionSheet';
import { MenuNote } from '@/components/campaign/compact/SheetMenuRows';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';

const MENU_W = 240;

const ROW =
  'flex w-full items-center gap-3 text-left text-ink hover:bg-brand/10 ' +
  'focus-visible:bg-brand/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ' +
  'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent';
const ROW_SIZE = 'min-h-10 px-4 text-sm';
const PANEL_ROW_SIZE = 'h-8 rounded-lg px-3 text-base';
const LIST = 'fixed z-60 rounded-xl border border-float-edge bg-surface';
const LIST_LOOK = 'py-1 shadow-[0_10px_25px_var(--color-canvas)]';
const PANEL_LIST_LOOK = 'p-1 shadow-[0_12px_32px_rgb(0_0_0/.6)]';

interface ScenesMenuProps {
  /** Names the menu, and the action sheet's title. */
  label: string;
  items: MenuItem[];
  /** The button's classes and content; it gets aria-haspopup and aria-expanded. */
  buttonClassName?: string;
  children?: ReactNode;
  /** Open without a button: under `rect`; on Escape the focus back to where it was, else to `from`. */
  opened?: { rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>; from: HTMLElement | null };
  /** With `opened`: the menu closed itself. */
  onClose?: () => void;
  title?: string;
  /** The popover's side under the button. */
  align?: 'left' | 'right';
  /** A small caption over the popover's rows, such as "Start from". */
  caption?: string;
  /** The caption over a submenu's list beside the rows; its command's label by default. */
  subCaption?: string;
  /** The action sheet's title; `label` by default. */
  sheetTitle?: string;
  /** The menu's own button, for a caller that hands focus back to it. */
  buttonRef?: Ref<HTMLButtonElement>;
  /** Drawn before the action sheet's title, such as what the menu is on. */
  sheetLead?: ReactNode;
  /** The popover as the app's other open menus draw it (MenuPanel): 264 px, rows of 32 with 16 px words. */
  asPanel?: boolean;
}

export default function ScenesMenu({ label, items, buttonClassName, children, title, align = 'right', caption, subCaption, sheetTitle, sheetLead, asPanel, opened: given, onClose, buttonRef }: ScenesMenuProps) {
  const compact = useCompactLayout();
  const coarse = useCoarsePointer();
  const sheet = compact || coarse;
  const width = asPanel ? 264 : MENU_W;
  const [own, setOpen] = useState(false);
  const open = !!given || own;
  const [sub, setSub] = useState<{ item: MenuSubmenu; top: number } | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useImperativeHandle(buttonRef, () => button.current!);
  const subList = useRef<HTMLDivElement>(null);
  // With `opened` the menu mounts as it opens: this is read before its first row takes the focus.
  const [hadFocus] = useState(() => document.activeElement as HTMLElement | null);

  const close = (focusButton = false) => {
    setOpen(false);
    setSub(null);
    setAt(null);
    if (focusButton) (given ? (hadFocus !== document.body && hadFocus) || given.from : button.current)?.focus();
    onClose?.();
  };

  // Placed once it is measured: under the button, or over it where the screen has no room below.
  useLayoutEffect(() => {
    const b = given?.rect ?? button.current?.getBoundingClientRect();
    if (!open || sheet || !b || !list.current) return;
    const height = list.current.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, align === 'right' ? b.right - width : b.left));
    const below = b.bottom + (asPanel ? 4 : 6);
    const top = below + height > window.innerHeight - 8 ? Math.max(8, b.top - 6 - height) : below;
    setAt({ left, top });
  }, [open, sheet, align, given, width, asPanel]);

  useEffect(() => {
    if (!open || sheet) return;
    list.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true });
    // A button that toggles this menu closes it itself; a press on a row or head it was opened from closes it like any other.
    const toggle = given?.from?.getAttribute('aria-haspopup') === 'menu' ? given.from : button.current;
    const onPress = (e: PointerEvent) => {
      const target = e.target as Node;
      if (![toggle, list.current, subList.current].some((el) => el?.contains(target))) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
    };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bound once per opening; `close` changes with every render, and a caller of `opened` keys the menu by its opening
  }, [open, sheet]);

  useEffect(() => {
    if (sub) subList.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [sub]);

  // The focus goes back to the button (or where the menu was opened from) before the command runs, so it does not fall to
  // the body with the pressed row; a command that opens a field or a window takes it from there.
  const run = (fn: () => void) => { close(true); fn(); };

  return (
    <>
      {!given && (
        <button
          ref={button}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={title ? label : undefined}
          title={title}
          onClick={() => (open ? close() : setOpen(true))}
          className={buttonClassName}
        >
          {children}
        </button>
      )}
      {sheet ? (
        open && <ActionSheet open title={sheetTitle ?? label} leading={sheetLead} items={items} onClose={() => close()} />
      ) : open && (
        <FloatingLayer>
          <div
            ref={list}
            role="menu"
            aria-label={label}
            onKeyDown={moveFocus}
            style={{ width, left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }}
            className={cn(LIST, asPanel ? PANEL_LIST_LOOK : LIST_LOOK)}
          >
            {caption && <div className="px-4 pt-2 pb-1 text-xs font-medium text-ink-muted">{caption}</div>}
            {items.map((item) => {
              if (item.kind === 'separator') return <div key={item.id} role="separator" className="my-1 h-px bg-hairline" />;
              if (item.kind !== 'command') return <div key={item.id} className="px-4 pt-2 pb-1 text-xs font-medium text-ink-muted">{item.label}</div>;
              const Icon = item.icon;
              const busy = !item.children && item.busy?.active;
              const opened = sub?.item.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                  aria-checked={item.checked}
                  title={item.title}
                  disabled={busy || item.disabled || undefined}
                  aria-haspopup={item.children ? 'menu' : undefined}
                  aria-expanded={item.children ? opened : undefined}
                  onClick={(e) => {
                    if (item.children) {
                      const top = e.currentTarget.getBoundingClientRect().top - 36;
                      setSub(opened ? null : { item, top });
                    } else if (item.keepsOpen) item.run();
                    else run(item.run);
                  }}
                  onKeyDown={(e) => {
                    if (item.children && e.key === 'ArrowRight') { e.preventDefault(); e.currentTarget.click(); }
                  }}
                  className={cn(ROW, item.note ? (asPanel ? 'rounded-lg px-3 py-3 text-base' : 'px-4 py-3 text-sm') : asPanel ? PANEL_ROW_SIZE : ROW_SIZE, item.tone === 'danger' && 'text-danger-ink!', opened && 'bg-brand/10 text-brand-ink')}
                >
                  {Icon && <Icon className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />}
                  {/* The panel's words stand on their capitals, as the sketch's; its few labels are never cut. */}
                  {item.note
                    ? <MenuNote label={item.label} note={item.note} />
                    : <span className={cn('flex-1', asPanel ? '[text-box:trim-both_cap_alphabetic]' : 'truncate')}>{busy ? item.busy?.label : item.label}</span>}
                  {item.checked && <Check className="size-4 shrink-0 text-brand-ink" aria-hidden="true" />}
                  {item.children && <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          {sub && at && (
            <div
              ref={subList}
              role="menu"
              aria-label={sub.item.label}
              onKeyDown={(e) => {
                moveFocus(e);
                if (e.key === 'ArrowLeft') { e.preventDefault(); setSub(null); list.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus(); }
              }}
              style={{
                width,
                left: at.left + 2 * width + 4 > window.innerWidth ? Math.max(8, at.left - width - 4) : at.left + width + 4,
                top: Math.max(8, sub.top),
              }}
              className={cn(LIST, asPanel ? PANEL_LIST_LOOK : LIST_LOOK)}
            >
              <div className="px-4 pt-2 pb-1 text-xs font-medium text-ink-muted">{subCaption ?? sub.item.label}</div>
              {sub.item.children.map((choice) => (
                <button key={choice.id} type="button" role="menuitem" onClick={() => run(choice.run)} className={cn(ROW, asPanel ? PANEL_ROW_SIZE : ROW_SIZE)}>
                  <span className="flex-1 truncate">{choice.label}</span>
                </button>
              ))}
            </div>
          )}
        </FloatingLayer>
      )}
    </>
  );
}
