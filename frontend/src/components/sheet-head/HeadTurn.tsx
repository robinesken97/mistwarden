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
import { INK, INK_ROW, ON_BRAND } from './types';
import { turnFields, turnSlotName, type Turn, type TurnField, type TurnSlotId } from './turnState';
import TurnSymbol from './TurnSymbol';
import InkIcon from './InkIcon';
import { endOnInk } from './bearing';

interface HeadTurnProps {
  turn: Turn;
  menu?: (slot: TurnSlotId) => FlatMenuItem[];
  /** A stat block: its sketch draws 24 px over the line, a sheet's 16. */
  creature?: boolean;
}

interface Open { slot: TurnSlotId; button: HTMLButtonElement; byKeyboard: boolean }

/** The tap area is 44 px high; the visible fill is each sketch's own, a sheet's 28 px and 8 past the words, a stat block's the whole 44 at the words' width. */
const FILL = { sheet: 'before:-inset-x-2 before:h-7', creature: 'before:inset-x-0 before:h-11' };
const FIELD = 'relative isolate outline-hidden before:absolute before:top-1/2 before:-z-10 before:-translate-y-1/2 before:rounded-lg before:transition-colors hover:before:bg-fill aria-expanded:before:bg-fill focus-visible:before:outline-2 focus-visible:before:outline-brand after:absolute after:-inset-x-2 after:top-1/2 after:h-11 after:-translate-y-1/2';
/**
 * Under 330 px of row the count of Bonus and Reaction stands above the end of its word, so the four still fit, and an
 * action's count with them: one row, one badge style. A lone action count, and the "+1" beside "1 attack", stay inline as
 * the sketches draw them. The sketch says -11 px from its 16 px line box, which is -14 px from this 1cap one: 2 px under
 * the hairline.
 */
const BADGE_ABOVE = '@max-[20.625rem]:absolute @max-[20.625rem]:-top-[14px] @max-[20.625rem]:right-0 @max-[20.625rem]:ml-0 @max-[20.625rem]:h-3.5 @max-[20.625rem]:min-w-3.5 @max-[20.625rem]:px-[3px]';

function Field({ field: { slot, word, tail, used, badge }, live, trim, raise }: { field: TurnField; live: boolean; trim: boolean; raise: boolean }) {
  return (
    <span className={cn(INK_ROW, 'relative gap-1.5 text-sm font-semibold whitespace-nowrap', used || !live ? 'text-ink-muted' : 'text-ink')}>
      <InkIcon size={16}><TurnSymbol slot={slot} size={16} className={used ? 'opacity-55' : live ? 'text-brand-ink' : undefined} /></InkIcon>
      <span ref={trim ? endOnInk : undefined} className={cn('tabular-nums', INK)}>
        {word}
        {tail && <span className="@max-[20.625rem]:hidden">{tail}</span>}
      </span>
      {badge && (
        <span data-turn-badge className={cn('-ml-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand-ink px-1 text-xs font-bold', ON_BRAND, raise && BADGE_ABOVE)}>
          <span className={INK}>{badge}</span>
        </span>
      )}
      {used && <span data-turn-strike aria-hidden="true" className="absolute inset-x-0 top-1/2 h-[0.09375rem] -translate-y-1/2 bg-ink-muted" />}
    </span>
  );
}

export default function HeadTurn({ turn, menu, creature }: HeadTurnProps) {
  const [open, setOpen] = useState<Open | null>(null);
  const fields = turnFields(turn);
  const actionRises = turn.action.label === undefined && fields.some((f) => f.slot !== 'action' && f.badge);
  const raise = (slot: TurnSlotId) => slot !== 'action' || actionRises;
  // Where the sketch puts it: centred under the field, inside the row's edges, 4 px under the field's 44 px.
  const at = open?.button.getBoundingClientRect();
  const row = open?.button.closest('[data-head-turn]')?.getBoundingClientRect();
  // The menu's sizes are in rem, so they grow with the root from 1920 px.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const close = () => {
    if (open?.byKeyboard) open.button.focus();
    setOpen(null);
  };

  return (
    <div data-head-turn className={cn('@container border-t border-hairline pb-[7px]', creature ? 'mt-6 pt-[1.125rem]' : 'mt-4 pt-4')}>
      <div className="flex justify-between">
        {/* A sheet's sketch ends every word on its ink, a stat block's does not. */}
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
            className={cn(FIELD, creature ? FILL.creature : FILL.sheet)}
          >
            <Field field={field} live trim={!creature} raise={raise(field.slot)} />
          </button>
        ) : (
          <div key={field.slot} role="group" aria-label={field.said} title={field.tail && `${field.said}.`}>
            <Field field={field} live={false} trim={!creature} raise={raise(field.slot)} />
          </div>
        )))}
      </div>
      {menu && open && at && row && (
        <CharacterContextMenu
          key={open.slot}
          x={Math.max(row.left, Math.min(at.left + at.width / 2 - 6.25 * rem, row.right - 12.5 * rem))}
          y={at.top + at.height / 2 + 1.625 * rem}
          above={at.top + at.height / 2 - 1.625 * rem}
          items={menu(open.slot)}
          title={turnSlotName(open.slot)}
          autoFocus={open.byKeyboard}
          className="w-[12.5rem]!"
          onClose={close}
        />
      )}
    </div>
  );
}
