// Added for Mistwarden on 2026-12-22.
/**
 * What is left of the turn in one line under the saves: Action, Bonus, Reaction and movement. Pressing a field opens the
 * owner's menu for it (Use, Undo last, Add one, Dash). Without `menu` (another player's view) the line is muted text. The
 * owner leaves it out outside a fight.
 */

import { useState } from 'react';
import CharacterContextMenu from '@/components/campaign/CharacterContextMenu';
import type { FlatMenuItem } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import { INK, INK_ROW } from './types';
import { turnFields, turnSlotName, type Turn, type TurnField, type TurnSlotId } from './turnState';
import TurnSymbol from './TurnSymbol';
import InkIcon from './InkIcon';
import { endOnInk } from './bearing';

interface HeadTurnProps {
  turn: Turn;
  menu?: (slot: TurnSlotId) => FlatMenuItem[];
}

interface Open { slot: TurnSlotId; button: HTMLButtonElement; byKeyboard: boolean }

/** The visible fill is 28 px high and 8 px past the words, the tap area 44. */
const FIELD = 'relative isolate outline-hidden before:absolute before:-inset-x-2 before:top-1/2 before:-z-10 before:h-7 before:-translate-y-1/2 before:rounded-lg before:transition-colors hover:before:bg-fill aria-expanded:before:bg-fill focus-visible:before:outline-2 focus-visible:before:outline-brand after:absolute after:-inset-x-2 after:top-1/2 after:h-11 after:-translate-y-1/2';
/** Under 330 px of row the count of Bonus and Reaction stands above the end of its word, so the four still fit. */
const BADGE_ABOVE = '@max-[20.625rem]:absolute @max-[20.625rem]:-top-[11px] @max-[20.625rem]:right-0 @max-[20.625rem]:ml-0 @max-[20.625rem]:h-3.5 @max-[20.625rem]:min-w-3.5 @max-[20.625rem]:px-[3px]';

function Field({ field: { slot, word, used, badge }, live }: { field: TurnField; live: boolean }) {
  return (
    <span className={cn(INK_ROW, 'relative gap-1.5 text-sm font-semibold whitespace-nowrap', used || !live ? 'text-ink-muted' : 'text-ink')}>
      <InkIcon size={16}><TurnSymbol slot={slot} size={16} className={used ? 'opacity-55' : live ? 'text-brand-ink' : undefined} /></InkIcon>
      <span ref={endOnInk} className={cn('tabular-nums', INK)}>{word}</span>
      {badge && (
        <span data-turn-badge className={cn('-ml-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand-ink px-1 text-xs font-bold text-brand-text', slot !== 'action' && BADGE_ABOVE)}>
          <span className={INK}>{badge}</span>
        </span>
      )}
      {used && <span data-turn-strike aria-hidden="true" className="absolute inset-x-0 top-1/2 h-[1.5px] -translate-y-1/2 bg-ink-muted" />}
    </span>
  );
}

export default function HeadTurn({ turn, menu }: HeadTurnProps) {
  const [open, setOpen] = useState<Open | null>(null);
  const fields = turnFields(turn);
  const at = open?.button.getBoundingClientRect();

  const close = () => {
    if (open?.byKeyboard) open.button.focus();
    setOpen(null);
  };

  return (
    <div data-head-turn className="@container mt-4 border-t border-hairline pt-4 pb-[7px]">
      <div className="flex justify-between">
        {fields.map((field) => (menu ? (
          <button
            key={field.slot}
            type="button"
            aria-label={field.said}
            title={`${field.said}.`}
            aria-expanded={open?.slot === field.slot}
            // The open menu closes on a press elsewhere; its own field closes it by the click.
            onMouseDown={open?.slot === field.slot ? (e) => e.stopPropagation() : undefined}
            onClick={(e) => setOpen(open?.slot === field.slot ? null : { slot: field.slot, button: e.currentTarget, byKeyboard: e.detail === 0 })}
            className={FIELD}
          >
            <Field field={field} live />
          </button>
        ) : (
          <div key={field.slot} role="group" aria-label={field.said}>
            <Field field={field} live={false} />
          </div>
        )))}
      </div>
      {menu && open && at && (
        <CharacterContextMenu
          key={open.slot}
          // The last field's menu ends with it (200 px is the menu's width), so it stays beside the card.
          x={open.slot === fields[fields.length - 1].slot ? at.right + 8 - 200 : at.left - 8}
          y={at.bottom + 12}
          items={menu(open.slot)}
          title={turnSlotName(open.slot)}
          autoFocus={open.byKeyboard}
          onClose={close}
        />
      )}
    </div>
  );
}
