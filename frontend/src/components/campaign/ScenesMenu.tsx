// ============================================
// ScenesMenu: a button that opens a menu of the Scenes panel (a card's ⋯,
// Create scene)
//
// The rows are MenuItems (components/ui/menu.ts), drawn as a popover under
// the button with a mouse, 240 px wide, flipped up where the screen has no
// room below; and as an action sheet (compact/ActionSheet.tsx) on a touch
// screen or a compact layout. A submenu's choices replace the rows in both,
// under a row back (in the popover its caption). A command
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
const ROW_SIZE = 'min-h-8 px-4 py-2 text-sm';
const PANEL_ROW_SIZE = 'min-h-8 rounded-lg px-3 py-2 text-base';
/** A row's words on their cap middle; a long name wraps. */
const WORDS = 'min-w-0 flex-1 break-words [text-box:trim-both_cap_alphabetic]';
const LIST = 'fixed z-60 max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain rounded-xl border border-float-edge bg-surface';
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
  /** The caption over a submenu's choices; its command's label by default. */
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
  const [sub, setSub] = useState<MenuSubmenu | null>(null);
  // The submenu just left: its row takes the focus again.
  const left = useRef<string | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useImperativeHandle(buttonRef, () => button.current!);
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
    const { offsetHeight: height, offsetWidth: wide } = list.current;
    const left = Math.max(8, Math.min(window.innerWidth - wide - 8, align === 'right' ? b.right - wide : b.left));
    const below = b.bottom + (asPanel ? 4 : 6);
    const top = below + height > window.innerHeight - 8 ? Math.max(8, b.top - 6 - height) : below;
    setAt({ left, top });
  }, [open, sheet, align, given, width, asPanel, sub]);

  useEffect(() => {
    if (!open || sheet) return;
    list.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true });
    // A button that toggles this menu closes it itself; a press on a row or head it was opened from closes it like any other.
    const toggle = given?.from?.getAttribute('aria-haspopup') === 'menu' ? given.from : button.current;
    const onPress = (e: PointerEvent) => {
      const target = e.target as Node;
      if (![toggle, list.current].some((el) => el?.contains(target))) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    };
    document.addEventListener('pointerdown', onPress);
    // Before the window the menu stands in hears it, so Escape closes the menu alone.
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('keydown', onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bound once per opening; `close` changes with every render, and a caller of `opened` keys the menu by its opening
  }, [open, sheet]);

  useEffect(() => {
    const next = sub ? '[data-choice]' : left.current && `[data-item="${left.current}"]`;
    if (next) list.current?.querySelector<HTMLElement>(next)?.focus({ preventScroll: true });
    if (!sub) left.current = null;
  }, [sub]);

  const back = () => { left.current = sub!.id; setSub(null); };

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
            aria-label={sub ? sub.label : label}
            onKeyDown={(e) => {
              moveFocus(e);
              if (sub && e.key === 'ArrowLeft') { e.preventDefault(); back(); }
            }}
            // As wide as its longest entry, so words stay on one line while the window allows.
            style={{ minWidth: width, width: 'max-content', maxWidth: 'min(32rem, calc(100vw - 16px))', left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }}
            className={cn(LIST, asPanel ? PANEL_LIST_LOOK : LIST_LOOK)}
          >
            {sub ? (<>
              <button type="button" role="menuitem" aria-label="Back" title="Back." onClick={back} className={cn(ROW, 'px-4 pt-2 pb-1 text-xs font-medium text-ink-muted', asPanel && 'rounded-lg px-3')}>
                {subCaption ?? sub.label}
              </button>
              {sub.children.map((choice) => (
                <button key={choice.id} type="button" role="menuitem" data-choice="" onClick={() => run(choice.run)} className={cn(ROW, asPanel ? PANEL_ROW_SIZE : ROW_SIZE)}>
                  <span className={WORDS}>{choice.label}</span>
                </button>
              ))}
            </>) : (<>
            {caption && <div className="px-4 pt-2 pb-1 text-xs font-medium text-ink-muted">{caption}</div>}
            {items.map((item) => {
              if (item.kind === 'separator') return <div key={item.id} role="separator" className="my-1 h-px bg-hairline" />;
              if (item.kind !== 'command') return <div key={item.id} className="px-4 pt-2 pb-1 text-xs font-medium text-ink-muted">{item.label}</div>;
              const Icon = item.icon;
              const busy = !item.children && item.busy?.active;
              return (
                <button
                  key={item.id}
                  data-item={item.id}
                  type="button"
                  role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                  aria-checked={item.checked}
                  title={item.title}
                  disabled={busy || item.disabled || undefined}
                  aria-haspopup={item.children ? 'menu' : undefined}
                  aria-expanded={item.children ? false : undefined}
                  onClick={() => {
                    if (item.children) setSub(item);
                    else if (item.keepsOpen) item.run();
                    else run(item.run);
                  }}
                  onKeyDown={(e) => {
                    if (item.children && e.key === 'ArrowRight') { e.preventDefault(); e.currentTarget.click(); }
                  }}
                  className={cn(ROW, item.note ? (asPanel ? 'rounded-lg px-3 py-3 text-base' : 'px-4 py-3 text-sm') : asPanel ? PANEL_ROW_SIZE : ROW_SIZE, item.tone === 'danger' && 'text-danger-ink!')}
                >
                  {Icon && <Icon className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />}
                  {/* Words stand on their capitals, on the icon's middle. */}
                  {item.note
                    ? <MenuNote label={item.label} note={item.note} />
                    : <span className={WORDS}>{busy ? item.busy?.label : item.label}</span>}
                  {/* The mark's slot stays when it is off, so that the row shows it can be on. */}
                  {item.checked !== undefined && <span className="size-4 shrink-0">{item.checked && <Check className="size-4 text-brand-ink" aria-hidden="true" />}</span>}
                  {item.children && <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />}
                </button>
              );
            })}
            </>)}
          </div>
        </FloatingLayer>
      )}
    </>
  );
}
