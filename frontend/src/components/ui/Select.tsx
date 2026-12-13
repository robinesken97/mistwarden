// Added for Mistwarden on 2026-12-13.
// ============================================
// Select: the app's one select, drawn as our own menu (Robin 13.12., mock B
// in .claude/mock-selectcmp): closed, a ghost button (words and a chevron, no
// border, a fill only under the pointer or while open); open, a rounded panel
// over the page with 40 px rows (44 on a touch screen), the row under the
// pointer or the keys filled, a check mark in the brand colour at the right
// of the chosen one, optgroups as muted group labels, a long list scrolling
// inside the panel. The panel is drawn on <body> (FloatingLayer), so a
// dialog, a scroll box or a transform around the select never clips it; it
// opens below the button, flips above it where there is no room, and stays on
// the screen.
//
// The WAI-ARIA select-only combobox: the focus stays on the button
// (aria-activedescendant names the row the keys are on). Enter, Space, Alt+Down
// and the arrows open it; the arrows, Home and End move; typing jumps to the
// first row that starts with what was typed; Enter or Space chooses; Escape
// closes it and keeps the focus on the button; Tab and a press outside close it.
//
// A hidden native <select> under the button holds the value: it takes
// `value`, `defaultValue`, `name`, `required`, the children (<option>,
// <optgroup>, or a component that draws them) and the ref, and a choice sets
// its value and sends it a `change` event, so `onChange={(e) =>
// e.target.value}` and a form's data are what they were with the browser's
// select. The rows are read from its options. An option's `data-short`, if
// it has one, is what the closed button shows for it (an import's tag where the
// menu lists the book's title); the menu always shows the option's words.
// ============================================

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { menuShown } from '@/components/ui/openMenus';
import { cn } from '@/utils/cn';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  /** Marks the control invalid (red ring) — set automatically inside <Field error>. */
  invalid?: boolean;
  /**
   * What the closed button shows in place of the chosen option's words (a
   * library filter's "CR 5", a member's "PC"). The menu keeps the options' own
   * words; a screen reader hears the button's aria-label and this short form.
   */
  display?: React.ReactNode;
}

interface Row {
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
}

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

/** The props that belong to the hidden native select; the rest go on the button. */
const NATIVE_KEYS = ['value', 'defaultValue', 'onChange', 'onInput', 'name', 'required', 'form', 'autoComplete', 'multiple', 'size'] as const;

function readRows(select: HTMLSelectElement): Row[] {
  return Array.from(select.options, (o) => ({
    value: o.value,
    label: o.text,
    disabled: o.disabled || (o.parentElement instanceof HTMLOptGroupElement && o.parentElement.disabled),
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : undefined,
  }));
}

/** The next row from `from` in `step`'s direction that can be chosen, or `from` where there is none. */
function nextEnabled(rows: Row[], from: number, step: 1 | -1): number {
  for (let i = from + step; i >= 0 && i < rows.length; i += step) if (!rows[i].disabled) return i;
  return from;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, invalid, children, display, style, ...rest },
  ref
) {
  const native: Record<string, unknown> = {};
  const button: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) ((NATIVE_KEYS as readonly string[]).includes(k) ? native : button)[k] = v;
  const disabled = rest.disabled === true;

  const selectRef = useRef<HTMLSelectElement>(null);
  useImperativeHandle(ref, () => selectRef.current as HTMLSelectElement);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [active, setActive] = useState(-1);
  // The chosen option, read back from the native select whenever what it holds may have changed.
  const [chosen, setChosen] = useState<{ index: number; value: string; label: string; short?: string }>({ index: -1, value: '', label: '' });
  const { value } = rest;
  useLayoutEffect(() => {
    const select = selectRef.current;
    if (!select) return;
    const option = select.options[select.selectedIndex];
    const next = { index: select.selectedIndex, value: option?.value ?? '', label: option?.text ?? '', short: option?.dataset.short };
    setChosen((cur) => (cur.index === next.index && cur.value === next.value && cur.label === next.label && cur.short === next.short ? cur : next));
    if (open) {
      const fresh = readRows(select);
      setRows((cur) => (JSON.stringify(cur) === JSON.stringify(fresh) ? cur : fresh));
    }
  }, [value, children, open]);

  const show = useCallback((at?: 'first' | 'last') => {
    const select = selectRef.current;
    if (!select || disabled) return;
    const list = readRows(select);
    setRows(list);
    const first = nextEnabled(list, -1, 1);
    const last = nextEnabled(list, list.length, -1);
    setActive(at === 'first' ? first : at === 'last' ? last : select.selectedIndex >= 0 && !list[select.selectedIndex]?.disabled ? select.selectedIndex : first);
    // Safari does not focus a button on a click; the keys are heard on the button.
    buttonRef.current?.focus({ preventScroll: true });
    setOpen(true);
  }, [disabled]);

  const close = useCallback(() => setOpen(false), []);

  const choose = (index: number) => {
    const select = selectRef.current;
    const row = rows[index];
    setOpen(false);
    if (!select || !row || row.disabled) return;
    if (select.selectedIndex !== index) {
      select.selectedIndex = index;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  // Open: a press outside the button and the panel closes it; the map hears that a menu was up (openMenus).
  useEffect(() => {
    if (!open) return undefined;
    const done = menuShown();
    const away = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && (buttonRef.current?.contains(target) || panelRef.current?.contains(target))) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('mousedown', away, true);
    return () => {
      done();
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('mousedown', away, true);
    };
  }, [open]);

  // Escape closes only the menu: a native listener on the button, so a dialog's
  // or a sheet's Escape listener on the document never hears the key.
  useEffect(() => {
    const anchor = buttonRef.current;
    if (!open || !anchor) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    anchor.addEventListener('keydown', onKey);
    return () => anchor.removeEventListener('keydown', onKey);
  }, [open]);

  // Where the panel stands: under the button, at least as wide, flipped above where there is no room, on the screen.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const anchor = buttonRef.current;
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const gap = 4;
      const edge = 8;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const r = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      panel.style.minWidth = `${Math.min(r.width, vw - 2 * edge)}px`;
      panel.style.maxHeight = '';
      const below = vh - r.bottom - gap - edge;
      const above = r.top - gap - edge;
      const want = Math.min(panel.scrollHeight, 20 * rem);
      const up = want > below && above > below;
      const room = Math.max(0, up ? above : below);
      const height = Math.min(want, room);
      panel.style.maxHeight = `${Math.min(20 * rem, room)}px`;
      const top = up ? r.top - gap - height : r.bottom + gap;
      const width = panel.offsetWidth;
      panel.style.top = `${Math.max(edge, Math.min(top, vh - edge - height))}px`;
      panel.style.left = `${Math.max(edge, Math.min(r.left, vw - edge - width))}px`;
      panel.dataset.side = up ? 'top' : 'bottom';
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, rows]);

  // The row the keys are on stays in view.
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  // Type-ahead: what was typed in the last half second, matched against the rows' starts.
  const typed = useRef({ text: '', at: 0 });
  const typeAhead = (key: string): boolean => {
    const select = selectRef.current;
    if (!select) return false;
    const now = Date.now();
    const text = (now - typed.current.at < 500 ? typed.current.text : '') + key.toLowerCase();
    typed.current = { text, at: now };
    const list = open ? rows : readRows(select);
    const from = open ? active : select.selectedIndex;
    // One letter pressed again and again steps through the rows that start with it.
    const same = text.split('').every((c) => c === text[0]);
    const prefix = same ? text[0] : text;
    const start = same || text.length === 1 ? from + 1 : Math.max(from, 0);
    for (let n = 0; n < list.length; n++) {
      const i = (start + n) % list.length;
      if (!list[i].disabled && list[i].label.trim().toLowerCase().startsWith(prefix)) {
        if (!open) show();
        setActive(i);
        return true;
      }
    }
    return text.length > 0;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    (button.onKeyDown as React.KeyboardEventHandler<HTMLButtonElement> | undefined)?.(e);
    if (e.defaultPrevented || disabled) return;
    const key = e.key;
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        e.preventDefault();
        show();
      } else if (key === 'Home' || key === 'End') {
        e.preventDefault();
        show(key === 'Home' ? 'first' : 'last');
      } else if (key.length === 1 && key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (typeAhead(key)) e.preventDefault();
      }
      return;
    }
    switch (key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((i) => nextEnabled(rows, i, 1));
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (e.altKey) choose(active);
        else setActive((i) => nextEnabled(rows, i, -1));
        return;
      case 'Home':
      case 'PageUp':
        e.preventDefault();
        setActive(nextEnabled(rows, -1, 1));
        return;
      case 'End':
      case 'PageDown':
        e.preventDefault();
        setActive(nextEnabled(rows, rows.length, -1));
        return;
      case 'Enter':
        e.preventDefault();
        choose(active);
        return;
      case ' ':
        e.preventDefault();
        // A space inside a typed word is part of the word.
        if (Date.now() - typed.current.at < 500 && typed.current.text) typeAhead(' ');
        else choose(active);
        return;
      case 'Escape':
        // Taken by the listener on the button below, before a dialog's.
        return;
      case 'Tab':
        close();
        return;
      default:
        if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && typeAhead(key)) e.preventDefault();
    }
  };

  let lastGroup: string | undefined;
  return (
    <>
      <button
        {...(button as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        ref={buttonRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        // The value, as a native select's, for a script or a test that reads it.
        value={chosen.value}
        style={style}
        className={cn(
          'inline-flex min-h-10 min-w-0 items-center gap-2 rounded-[10px] bg-transparent py-2 pl-3 pr-2 text-start text-ink transition-colors pointer-coarse:min-h-11 pointer-coarse:text-base',
          // Full width unless the caller sets one: two width utilities would be decided by the stylesheet's order, not the caller.
          !/(^|\s)(\S+:)?!?w-/.test(className ?? '') && 'w-full',
          'hover:bg-ink/[.06] aria-expanded:bg-ink/[.06] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
          invalid && 'ring-2 ring-danger/60',
          className
        )}
        onClick={(e) => {
          (button.onClick as React.MouseEventHandler<HTMLButtonElement> | undefined)?.(e);
          if (e.defaultPrevented) return;
          if (open) close();
          else show();
        }}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          (button.onBlur as React.FocusEventHandler<HTMLButtonElement> | undefined)?.(e);
          close();
        }}
      >
        {/* Never cut off: a closed select shows a short form (display, an option's data-short) or wraps. */}
        <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', CAP)}>{display ?? chosen.short ?? chosen.label}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
      </button>
      <select
        {...(native as React.SelectHTMLAttributes<HTMLSelectElement>)}
        ref={selectRef}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        disabled={disabled}
      >
        {children}
      </select>
      {open && (
        <FloatingLayer>
          <div
            ref={panelRef}
            id={listId}
            role="listbox"
            data-select-menu=""
            aria-label={typeof button['aria-label'] === 'string' ? (button['aria-label'] as string) : undefined}
            aria-labelledby={button['aria-label'] ? undefined : (button['aria-labelledby'] as string | undefined)}
            // Inside the panel, nothing below it hears a press: not a row's click, not a menu's "press outside".
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault(); // the focus stays on the button
              e.stopPropagation();
            }}
            onClick={(e) => e.stopPropagation()}
            className="fixed left-0 top-0 z-100 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-xl border border-ink/10 bg-surface p-1.5 text-base text-ink shadow-[0_12px_32px_rgba(0,0,0,.45)]"
          >
            {rows.map((row, i) => {
              const heading = row.group !== undefined && row.group !== lastGroup ? row.group : undefined;
              lastGroup = row.group;
              const selected = i === chosen.index;
              return (
                <div key={i} role="presentation">
                  {heading !== undefined && (
                    <div aria-hidden="true" className="flex h-8 items-end px-3 pb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      <span className={CAP}>{heading}</span>
                    </div>
                  )}
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={row.disabled || undefined}
                    onPointerMove={() => !row.disabled && setActive(i)}
                    onClick={() => choose(i)}
                    className={cn(
                      'flex min-h-10 cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-3 py-2 pointer-coarse:min-h-11',
                      i === active && 'bg-ink/[.08]',
                      row.disabled && 'cursor-not-allowed opacity-50'
                    )}
                  >
                    {/* The row's words on its cap band, chosen or not: the check sits at the far end, not beside them. */}
                    <span className={cn('min-w-0', CAP)}>{row.label}</span>
                    {selected && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-ink" />}
                  </div>
                </div>
              );
            })}
          </div>
        </FloatingLayer>
      )}
    </>
  );
});
