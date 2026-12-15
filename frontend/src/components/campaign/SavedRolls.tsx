// Added for Mistwarden on 2026-12-16.
// ============================================
// SavedRolls: the dice panel's saved rolls, in the two looks under review (/dev/rail-dice ?roller=a|b)
//
// SavedRollRows (A): the app's rows, the roll's die in the ring, its name over its formula; a press rolls. Three in
// sight, the rest in the menu. SavedRollsMenu (B, and A's "All"): the app's menu (MenuPanel) with the same rolls, the
// formula at the right, a search field from 8 rolls on, "Add or edit rolls" last.
// ============================================

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { ChevronDown, Dices, Plus } from 'lucide-react';
import type { DiceMacro } from '@/types';
import { BlockHeader } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { DieIcon } from '@/components/ui/DieButton';
import IconButton from '@/components/ui/IconButton';
import { MenuPanel } from '@/components/ui/MenuPanel';
import { menuShown } from '@/components/ui/openMenus';
import { RowText } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import { dieForExpression } from '@/utils/rollFormula';
import { savedRollDetail } from '@/utils/savedRolls';

/** What a press needs of a saved roll. */
export type SavedRoll = Pick<DiceMacro, 'id' | 'name' | 'expression' | 'characterName' | 'purpose'>;

/** The 4d6kh3 button as a saved roll: always there and first, so it needs no stored default. */
export const ABILITY_SCORE: SavedRoll = { id: 'ability-score', name: 'Ability score', expression: '4d6kh3', characterName: null, purpose: null };

/** A button that is a whole list row (index.css .select-row): its text, and a chevron whose ink stands on the rows' right line. */
export const SELECT_ROW_BUTTON = 'select-row items-center rounded-[10px] text-left transition-colors hover:bg-ink/[.06] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50';

/** The rows of A in sight; the rest are in the menu. */
const ROWS_IN_SIGHT = 3;
/** Rolls from which the menu has its search field. */
const SEARCH_FROM = 8;

interface SavedRollsProps {
  rolls: SavedRoll[];
  onRoll: (roll: SavedRoll) => void;
  /** Opens the Saved rolls dialog: add, edit, delete. */
  onManage: () => void;
  disabled?: boolean;
}

/** The die a roll is made with; a formula the app has no solid for (a flat number) takes the plain dice. */
function RollDie({ expression, size }: { expression: string; size: number }) {
  const face = dieForExpression(expression);
  return face !== null ? <DieIcon face={face} size={size} /> : <Dices style={{ width: size, height: size }} className="text-accent-ink" aria-hidden="true" />;
}

const tooltip = (roll: SavedRoll) => [`${roll.name}: ${roll.expression}`, savedRollDetail(roll)].filter(Boolean).join(', ');

/** A button that opens the rolls in the app's menu; a choice rolls at once. */
export function SavedRollsMenu({ rolls, onRoll, onManage, disabled, label, anchor, row, className, children }: SavedRollsProps & {
  label: string;
  /** The button is a plain list row (SELECT_ROW_BUTTON) whose children are its text block, not a soft button. */
  row?: boolean;
  /** What the menu is as wide as and stands by; left out, its button. */
  anchor?: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const close = () => {
    // The focus goes back from the search field; on the button it never left.
    if (panel.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
    setOpen(false);
  };
  const show = () => {
    setActive(-1);
    button.current?.focus({ preventScroll: true }); // Safari does not focus a button on a click
    setOpen(true);
  };
  const choose = (index: number) => {
    close();
    if (index === rolls.length) onManage();
    else if (rolls[index]) onRoll(rolls[index]);
  };

  // As ui/Select's: a press outside closes it, and the map hears that a menu was up.
  useEffect(() => {
    if (!open) return undefined;
    const done = menuShown();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    // On the window and first, so a sheet's or the page's Escape does not also close what is under the menu.
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      button.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      done();
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  /** The keys of the button and of the menu's search field: the rows drawn now are the ones the search leaves. */
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); }
      return;
    }
    if (e.key === 'Tab') { close(); return; }
    const typing = e.target instanceof HTMLInputElement;
    const shown = Array.from(panel.current?.querySelectorAll('[role=option]') ?? [], (row) => Number(row.id.slice(id.length + 1)));
    const at = shown.indexOf(active);
    if (e.key === 'Enter' || (e.key === ' ' && !typing)) {
      e.preventDefault();
      if (at >= 0) choose(active);
      return;
    }
    const to = e.key === 'ArrowDown' ? Math.min(at + 1, shown.length - 1)
      : e.key === 'ArrowUp' ? Math.max(at - 1, 0)
      : e.key === 'Home' && !typing ? 0
      : e.key === 'End' && !typing ? shown.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setActive(shown[to]);
  };

  const trigger = {
    ref: button,
    type: 'button' as const,
    role: 'combobox',
    'aria-label': label,
    'aria-haspopup': 'listbox' as const,
    'aria-expanded': open,
    'aria-controls': open ? id : undefined,
    'aria-activedescendant': open && active >= 0 ? `${id}-${active}` : undefined,
    onClick: () => (open ? close() : show()),
    onKeyDown,
    disabled,
  };

  return (
    <>
      {row ? (
        <button {...trigger} className={cn(SELECT_ROW_BUTTON, className)}>
          {children}
          <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
        </button>
      ) : (
        <Button {...trigger} variant="soft" className={className}>
          {children}
          <ChevronDown aria-hidden="true" className="-ml-0.5 size-5 shrink-0 text-ink-muted" />
        </Button>
      )}
      {open && (
        <MenuPanel
          ref={panel}
          id={id}
          anchor={anchor ?? button}
          aria-label={label}
          items={[
            ...rolls.map((roll) => ({
              label: roll.name,
              selected: false,
              icon: <RollDie expression={roll.expression} size={20} />,
              // Up to 200 characters: a long formula wraps in its column, so the name keeps its room.
              value: <span className="w-full max-w-32 whitespace-normal text-right text-sm leading-5 [overflow-wrap:anywhere]">{roll.expression}</span>,
            })),
            { label: 'Add or edit rolls', selected: false, icon: <Plus aria-hidden="true" className="size-5 shrink-0 text-ink-muted" /> },
          ]}
          look={{ compact: true, ...(rolls.length >= SEARCH_FROM && { search: { label: 'Search saved rolls', air: 12 } }) }}
          active={active}
          onActive={setActive}
          onChoose={choose}
          onKeyDown={onKeyDown}
        />
      )}
    </>
  );
}

/** A: the sub-header with the number, "All" and "+", then the first three as rows, a press of a row rolls it. */
export function SavedRollRows({ rolls, onRoll, onManage, disabled }: SavedRollsProps) {
  const group = useRef<HTMLElement>(null);
  const titleId = useId();
  return (
    <section ref={group} aria-labelledby={titleId} className="row-group row-group-ruled">
      {/* As high as the sub-header: the two actions' hit areas overhang it, and reach over the first row (relative). */}
      <div className="flex h-(--row-sub) items-center justify-between">
        <BlockHeader id={titleId} tone="sub" count={rolls.length}>Saved rolls</BlockHeader>
        <div className="relative flex items-center gap-u4">
          {rolls.length > ROWS_IN_SIGHT && (
            <SavedRollsMenu rolls={rolls} onRoll={onRoll} onManage={onManage} disabled={disabled} label="All saved rolls" anchor={group} className="bg-transparent! px-3! font-normal! text-ink-secondary! hover:bg-fill!">
              <span className="[text-box:trim-both_cap_alphabetic]">All</span>
            </SavedRollsMenu>
          )}
          {/* The plus's ink, not its box, ends on the rows' right line. */}
          <IconButton ghost size="box" icon={Plus} label="Manage saved rolls" title="Saved rolls: add, edit or delete" onClick={onManage} className="-mr-3.5" />
        </div>
      </div>
      <ul className="select-rows mt-u4">
        {rolls.slice(0, ROWS_IN_SIGHT).map((roll) => (
          <li key={roll.id}>
            <button
              type="button"
              onClick={() => onRoll(roll)}
              disabled={disabled}
              title={tooltip(roll)}
              aria-label={roll.name}
              className={SELECT_ROW_BUTTON}
            >
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-light ring-2 ring-inset ring-ink-muted">
                <RollDie expression={roll.expression} size={24} />
              </span>
              <span className="min-w-0 flex-1 font-bold">
                <RowText
                  title={roll.name}
                  line={<span className="font-normal [overflow-wrap:anywhere]">{[roll.expression, savedRollDetail(roll)].filter(Boolean).join(', ')}</span>}
                />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
