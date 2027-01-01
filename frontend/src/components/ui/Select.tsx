// Added for Mistwarden on 2026-12-13.
// ============================================
// Select: the app's one select, drawn as our own menu (Robin 13.12., mock B
// in .claude/mock-selectcmp): closed, a ghost button (words and a chevron, no
// border, a fill only under the pointer or while open); open, the shared
// MenuPanel.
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
// menu lists the book's title); the menu always shows the option's words, and
// an option's `data-hint` as a short muted word at the row's right (the tag),
// its `data-color` as a dot before the words (a rarity's).
//
// `multiple` (the native attribute; the Library's source filter): the rows are a listbox with
// aria-multiselectable, every chosen option checked. A click, Enter or Space toggles the row and the menu stays open;
// Escape, Tab and a press outside close it. `onChange` reads `e.target.selectedOptions`. A menu with a search field
// (menuLook) takes the focus there on Tab; from the field Tab goes on from the button.
// ============================================

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { MenuPanel, type MenuLook } from '@/components/ui/MenuPanel';
import { menuShown } from '@/components/ui/openMenus';
import Button from '@/components/ui/Button';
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
  /** Every pick calls this, the checked one too; a row is checked only where `value` names it (a menu of things to do passes ""). */
  onPick?: (value: string) => void;
  /** A symbol before each option's words, in the menu and on the closed button (DamageTypeSelect's damage types; `closed` there, for another one). */
  optionIcon?: (value: string, closed?: boolean) => React.ReactNode;
  /** What stands at an option's right in place of its `data-hint`: a symbol and a value, centred in one column (MenuPanel value). */
  optionValue?: (value: string) => React.ReactNode;
  /** A muted second line in an option's row (MenuPanel line). */
  optionLine?: (value: string) => string | undefined;
  /**
   * The closed button is a whole list row (index.css ROWS .select-row): `display` draws its symbol and text, on the list's
   * lines, the chevron ends on its right line, and the rounded highlight and the menu reach 12 px past both.
   */
  row?: boolean;
  /** The open menu is exactly as wide as the field, long names wrap (a `row`'s always is). */
  fit?: boolean;
  /** The menu's rows in two columns (short choices of one kind, the 13 damage types). */
  menuColumns?: 2;
  /** A field of the menu's own under its rows (MenuPanel footer; two columns only). */
  menuFooter?: React.ReactNode;
  /** A muted line at the foot of the menu (MenuPanel note). */
  note?: string;
  /** The menu's opt-in look (MenuPanel look; the pilot page). */
  menuLook?: MenuLook;
  /** Closed, the app's soft button showing `display`, no chevron: a row's "Use" that opens a menu of its ways. */
  asButton?: boolean;
  /** The menu opens: what a pick from it goes by is what stood here now. */
  onOpen?: () => void;
  /** With `multiple`: the picks that close the menu all the same. */
  closeOn?: (value: string) => boolean;
}

interface Row {
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
  hint?: string;
  color?: string;
  /** The option's data-short (a book's tag): the menu's search finds it too. */
  short?: string;
  /** The option's data-head: it stands for its whole group (MenuPanel head). */
  head: boolean;
  /** The option's data-action: the last row, which does something else (MenuPanel action). */
  action: boolean;
  /** The option's data-rule: a hairline over it (MenuPanel rule). */
  rule: boolean;
  /** The option is chosen (with `multiple`, any number of them). */
  selected: boolean;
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
    hint: o.dataset.hint,
    color: o.dataset.color,
    short: o.dataset.short,
    head: o.dataset.head !== undefined,
    action: o.dataset.action !== undefined,
    rule: o.dataset.rule !== undefined,
    selected: o.selected,
  }));
}

/** The next row from `from` in `step`'s direction that can be chosen, or `from` where there is none. */
function nextEnabled(rows: Row[], from: number, step: 1 | -1): number {
  for (let i = from + step; i >= 0 && i < rows.length; i += step) if (!rows[i].disabled) return i;
  return from;
}

/** The row a menu starts on: the (first) chosen one, else the first. */
const startRow = (select: HTMLSelectElement, list: Row[]) => (select.selectedIndex >= 0 && !list[select.selectedIndex]?.disabled ? select.selectedIndex : nextEnabled(list, -1, 1));

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, invalid, children, display, optionIcon, optionValue, optionLine, row: asRow, fit, menuColumns, menuFooter, note, menuLook, onPick, onOpen, asButton, closeOn, style, ...rest },
  ref
) {
  const native: Record<string, unknown> = {};
  const button: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) ((NATIVE_KEYS as readonly string[]).includes(k) ? native : button)[k] = v;
  const disabled = rest.disabled === true;
  const multiple = rest.multiple === true;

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
    // Several chosen: opens with no row active (none filled, also on touch); the first arrow key activates one (startRow).
    setActive(at === 'first' ? first : at === 'last' ? last : multiple ? -1 : startRow(select, list));
    // Safari does not focus a button on a click; the keys are heard on the button.
    buttonRef.current?.focus({ preventScroll: true });
    onOpen?.();
    setOpen(true);
  }, [disabled, multiple, onOpen]);

  const close = useCallback(() => setOpen(false), []);
  /** An arrow key: the next row, or, while none is active (a `multiple` menu just opened), the start row. */
  const step = (dir: 1 | -1) => setActive((i) => (i < 0 && selectRef.current ? startRow(selectRef.current, rows) : nextEnabled(rows, i, dir)));

  const choose = (index: number) => {
    const select = selectRef.current;
    const row = rows[index];
    if (multiple) {
      // Toggled, and the menu stays open for the next one.
      if (!select || !row || row.disabled) return;
      select.options[index].selected = !select.options[index].selected;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      if (closeOn?.(row.value)) { setOpen(false); buttonRef.current?.focus(); }
      return;
    }
    setOpen(false);
    if (panelRef.current?.contains(document.activeElement)) buttonRef.current?.focus(); // chosen from the search field
    if (!select || !row || row.disabled) return;
    if (onPick) { onPick(select.options[index].value); return; }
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
        step(1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (e.altKey) { if (multiple) close(); else choose(active); }
        else step(-1);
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
      case 'Tab': {
        const field = e.shiftKey ? null : panelRef.current?.querySelector<HTMLInputElement>('input:not(:disabled)');
        if (!field) { close(); return; }
        e.preventDefault();
        e.stopPropagation(); // a dialog's focus trap would pull the focus back into the dialog
        field.focus();
        return;
      }
      default:
        if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && typeAhead(key)) e.preventDefault();
    }
  };

  const trigger: React.ButtonHTMLAttributes<HTMLButtonElement> & React.RefAttributes<HTMLButtonElement> = {
    ...(button as React.ButtonHTMLAttributes<HTMLButtonElement>),
    ref: buttonRef,
    type: 'button',
    role: 'combobox',
    'aria-haspopup': 'listbox',
    'aria-expanded': open,
    'aria-controls': open ? listId : undefined,
    'aria-activedescendant': open && active >= 0 ? `${listId}-${active}` : undefined,
    'aria-invalid': invalid || undefined,
    // The value, as a native select's, for a script or a test that reads it.
    value: chosen.value,
    style,
    onClick: (e) => {
      (button.onClick as React.MouseEventHandler<HTMLButtonElement> | undefined)?.(e);
      if (e.defaultPrevented) return;
      if (open) close();
      else show();
    },
    onKeyDown,
    onBlur: (e) => {
      (button.onBlur as React.FocusEventHandler<HTMLButtonElement> | undefined)?.(e);
      // The focus going into the menu (its search field) keeps it open.
      if (e.relatedTarget instanceof Node && panelRef.current?.contains(e.relatedTarget)) return;
      close();
    },
  };

  return (
    <>
      {asButton ? <Button {...trigger} variant="soft" className={className}>{display}</Button> : (
      <button
        {...trigger}
        className={cn(
          asRow ? 'select-row focus-visible:-outline-offset-2' : 'inline-flex min-h-10 gap-2 py-2 pl-3 pr-2 pointer-coarse:min-h-11 focus-visible:outline-offset-1',
          'min-w-0 items-center rounded-[10px] bg-transparent text-start text-ink transition-colors pointer-coarse:text-base',
          // Full width unless the caller sets one: two width utilities would be decided by the stylesheet's order, not the caller.
          !asRow && !/(^|\s)(\S+:)?!?w-/.test(className ?? '') && 'w-full',
          'hover:bg-ink/[.06] aria-expanded:bg-ink/[.06] focus-visible:outline-2 focus-visible:outline-brand',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
          invalid && 'ring-2 ring-danger/60',
          className
        )}
      >
        {/* Never cut off: a closed select shows a short form (display, an option's data-short) or wraps. */}
        {optionIcon && !asRow && chosen.index >= 0 && optionIcon(chosen.value, true)}
        <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', !asRow && CAP)}>{display ?? chosen.short ?? chosen.label}</span>
        {/* 20 px; the button gap is 8, so -ml-0.5 makes the text-chevron gap 6. */}
        <ChevronDown aria-hidden="true" className="-ml-0.5 size-5 shrink-0 text-ink-muted" />
      </button>
      )}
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
        <MenuPanel
          ref={panelRef}
          id={listId}
          anchor={buttonRef}
          items={rows.map((row, i) => ({ label: row.label, selected: multiple ? row.selected : onPick ? value !== undefined && row.value === String(value) : i === chosen.index, disabled: row.disabled, group: row.group, hint: row.hint, color: row.color, match: row.short, head: row.head, action: row.action, rule: row.rule, icon: optionIcon?.(row.value), value: optionValue?.(row.value), line: optionLine?.(row.value) }))}
          aria-multiselectable={multiple || undefined}
          // The focus in the menu's search field: Escape and Tab close the menu and give the focus back to the button, from where Tab goes on.
          onKeyDown={(e) => {
            if (e.key !== 'Escape' && e.key !== 'Tab') return;
            if (e.key === 'Tab') {
              // Between the panel's own controls (a footer's field and its button) Tab stays in the menu.
              const stops = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled, [hidden])') ?? []);
              const next = stops[stops.indexOf(e.target as HTMLElement) + (e.shiftKey ? -1 : 1)];
              if (next) { e.preventDefault(); e.stopPropagation(); next.focus(); return; }
            }
            if (e.key === 'Escape' || e.shiftKey) e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            buttonRef.current?.focus();
          }}
          columns={menuColumns}
          footer={menuFooter}
          note={note}
          fit={asRow || fit}
          look={menuLook}
          active={active}
          onActive={setActive}
          onChoose={choose}
          aria-label={typeof button['aria-label'] === 'string' ? (button['aria-label'] as string) : undefined}
          aria-labelledby={button['aria-label'] ? undefined : (button['aria-labelledby'] as string | undefined)}
        />
      )}
    </>
  );
});
