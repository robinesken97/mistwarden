// Added for Mistwarden on 2026-12-14.
// ============================================
// EffectRow: one effect or condition in a list (the sheet's effects, the
// token card, the GM's active effects, an area list), as the round-5 mocks
// draw it (base.css `.erow` with a ring): a library row, so the 40 px symbol
// in its school or class ring, the name 16/20 bold, one meta line of key facts
// with short hairlines 6 px below, chips 6 px under that (a term, "Hidden",
// a control's rounds), then the actions in fixed 64 px slots (End, Move,
// Give back, Accept). The list decides the slots, not the row: every row of a
// list passes the same number of actions, a null leaving its slot empty, so
// each kind of button stands in its own column. A row of a list with no
// actions lets its text run to the right edge.
//
// Built on StaticLibraryRow (slots, extra) and the soft Button. The caller
// passes callbacks, so the sheet and the token card can share it.
// ============================================

import type { ReactNode } from 'react';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import Button from './Button';
import Tooltip from './Tooltip';
import { cn } from '@/utils/cn';
import type { SpellSymbolSpec, SpellTier } from '@/utils/libraryRowContent';

/** One action in a slot: a soft button, 64 px wide. */
export interface EffectRowAction {
  /** The button's word: End, Move, Give back, Accept, Show. */
  label: string;
  onClick: () => void;
  /** The full name for a screen reader ("End Bless"); the word and the effect's name by default. */
  ariaLabel?: string;
  /** A toggle's state (Hide): the word in the accent while it is on. */
  pressed?: boolean;
  disabled?: boolean;
  /** Why it cannot be used now: greyed out, the reason in a tooltip on hover, focus and tap; it stays focusable (aria-disabled), so the reason is reachable. */
  reason?: string;
}

/** Under the row, from the text column on: 40 px symbol and 12 px gap (StandardActions.tsx has the same). */
const ROW_DETAILS = 'flex flex-wrap gap-3 pb-2.5 pl-[3.25rem]';

export interface EffectRowProps {
  /** The ring's symbol: a StateIcon at 20 px, or any 20 px symbol node. */
  icon: ReactNode;
  /** `icon` is a whole 40 px disc of its own (tokenCard StateDisc): no ring round it. */
  bare?: boolean;
  /** The ring's colour (a school's or class's, libraryRowContent; grey for none). */
  ring: string;
  /** A spell's whole disc (libraryRowContent spellSymbol), in place of `icon` and `ring`. */
  disc?: SpellSymbolSpec;
  /** A spell family's higher tier, drawn on the ring (SymbolDisc). */
  tier?: SpellTier;
  name: string;
  /** The meta line: the key facts, whole, with short hairlines between them ("3 rounds", "Odo"). */
  parts?: ReactNode[];
  /** Chips 6 px under the meta line (StatusPill size md). */
  chips?: ReactNode;
  /** One entry per slot of the list; null leaves that slot empty. A row whose entries are all null (or none) runs its text to the right edge. */
  actions?: Array<EffectRowAction | null>;
  /** The slots' width in px, one for all or one per slot; 64 by default ("Give back" needs 96). The same in every row of a list. */
  slotWidth?: number | number[];
  className?: string;
  /** Buttons under the row, over its whole width: more than the slots hold (an affliction's next step). */
  under?: ReactNode;
}

export default function EffectRow({ icon, bare, ring, disc, tier, name, parts, chips, actions, slotWidth = 64, className, under }: EffectRowProps) {
  return (
    <StaticLibraryRow
      className={className}
      symbol={bare ? icon : disc ? <SymbolDisc {...disc} className="size-10" /> : <SymbolDisc ring={ring} tier={tier} className="size-10">{icon}</SymbolDisc>}
      name={name}
      parts={parts ?? []}
      extra={chips}
      // A row with no control at all lets its name and meta run into the empty slots (mock d02e3236, `.erow:has(>.slot:empty)`).
      slots={(actions?.some(Boolean) ? actions : []).map((action, i) => ({
        width: Array.isArray(slotWidth) ? slotWidth[i] ?? 64 : slotWidth,
        node: action && (() => {
          const button = (
            <Button
              variant="soft"
              className={cn('w-full px-0! aria-pressed:text-brand-ink', action.reason && 'opacity-50 cursor-not-allowed')}
              aria-label={action.ariaLabel ?? `${action.label} ${name}`}
              aria-pressed={action.pressed}
              aria-disabled={action.reason ? true : undefined}
              disabled={action.disabled}
              onClick={action.reason ? undefined : action.onClick}
            >
              {action.label}
            </Button>
          );
          return action.reason ? <Tooltip content={action.reason} tap className="w-full">{button}</Tooltip> : button;
        })(),
      }))}
    >
      {under && <div className={ROW_DETAILS}>{under}</div>}
    </StaticLibraryRow>
  );
}
