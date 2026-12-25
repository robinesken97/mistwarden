// Added for Mistwarden on 2026-12-22.
/**
 * What a smite's Add asks before it puts its dice on the next damage roll: the slot level (the Cast button's menu), and on suggest
 * whether the app spends the slot then. Nothing is spent here: the damage roll does that. A smite's dice against some creature types
 * stand under it as a switch: on where the app knows the target's type, else set by hand (the players are not sent it).
 */

import { spellSymbol } from '@/utils/libraryRowContent';
import { useState, type RefObject } from 'react';
import { levelName, remainingSlots, spendsOnCast, spendsPact, type CastSlot, type SlotPool } from '@/utils/sheetMechanics';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { BlockStack, AutomationHint, Button } from '@/components/ui';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import CastMenu, { slotRow, type CastRow } from './castMenu';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { DiceFigure } from './attackParts';
import CastPopover from './CastPopover';
import { CAP } from '../sheetStyle';

interface SlotAddProps {
  anchor: RefObject<HTMLElement | null>;
  name: string;
  sheet: FifthEditionCharacterData;
  mode: ReturnType<typeof spendsOnCast>;
  /** The slots to choose from (sheetMechanics.ts castSlots). */
  levels: readonly CastSlot[];
  /** What the rider adds with a slot of this level. */
  what: (level: number) => CastRow['what'];
  /** The dice a slot of this level puts on the roll, with their damage type. */
  adds: (level: number) => React.ReactNode;
  onAdd: (slot: { level: number; spend: boolean; pool?: SlotPool }) => void;
  onClose: () => void;
  versus?: { types: readonly string[]; dice: string; on: boolean; onChange: (on: boolean) => void };
  /** Real dice: the slot is spent on the choice, since no damage roll comes. */
  atOnce?: boolean;
}

export default function SlotAdd({ anchor, name, sheet, mode, levels, what, adds, onAdd, onClose, versus, atOnce }: SlotAddProps) {
  const open = levels.filter((l) => mode === 'leave' || l.left > 0);
  const only = open.length === 1 ? open[0] : null;
  // On suggest one slot goes straight to the question; else the menu stands, also with one row (it has the switch).
  const [slot, setSlot] = useState<CastSlot | null>(mode === 'ask' ? only : null);
  const level = slot?.level ?? null;
  const pact = !!slot && spendsPact(sheet, slot);
  const slotName = level === null ? '' : `${levelName(level).replace(' level', '-level')}${pact ? ' pact' : ''} slot`;
  const left = !slot ? 0 : pact ? remainingSlots(sheet, 'pact') : levels.find((l) => l.level === level && l.pool === slot.pool)?.left ?? 0;
  const add = ({ level, pool }: CastSlot, spend: boolean) => onAdd({ level, spend, ...(pool !== undefined && { pool }) });
  const against = versus && versus.types.join(' or ').replace(/^./, (c) => c.toUpperCase());
  // One switch for both steps, under what is picked.
  const toggle = versus && <OnOff label={against!} checked={versus.on} onChange={versus.onChange} />;
  const switchRow = versus && (
    <div className="flex min-h-11 items-center gap-u12 border-t border-hairline">
      <span className={`min-w-0 flex-1 text-base ${CAP}`}>{against}</span>
      <span className={`text-base ${CAP}`}><DiceFigure dice={versus.dice} sign="+" /></span>
      {toggle}
    </div>
  );
  // In the menu it stands on the levels' lines: the words where theirs start, dice and switch at the end.
  const menuSwitch = versus && (
    <>
    {/* The line apart from the row: a margin on the row's subgrid would move its columns. */}
    <div aria-hidden className="col-span-full mt-u6 border-t border-hairline" />
    <div className="col-span-full grid min-h-11 grid-cols-subgrid items-center pt-u6">
      <span className={`col-span-2 col-start-2 text-base ${CAP}`}>{against}</span>
      <span className="col-start-4 flex items-center justify-end gap-u12">
        <span className={`text-base whitespace-nowrap ${CAP}`}><DiceFigure dice={versus.dice} sign="+" /></span>
        {toggle}
      </span>
    </div>
    </>
  );
  return (
    <CastPopover anchor={anchor} title={name} symbol={spellSymbol({ name })} menu={level === null} shows={level === null ? 'menu' : 'slot'} onClose={onClose}>
      {!slot || level === null ? (
        <>
          <CastMenu name={name} verb="Add" rows={levels.map((l) => slotRow(l, what(l.level), mode !== 'leave'))} foot={menuSwitch}
            onChoose={(choice) => {
              const picked = levels.find((l) => (choice === 'pact' ? l.pool === 'pact' : l.pool !== 'pact' && l.level === choice))!;
              if (mode === 'ask') setSlot(picked); else add(picked, mode === 'spend');
            }} />
          {mode === 'spend' && <p className={`mt-u12 mb-u12 px-3 text-sm text-ink-muted ${CAP}`}>{atOnce ? 'The slot is spent right away.' : 'The slot is spent with the damage roll.'}</p>}
        </>
      ) : (
        <div data-autofocus role="group" aria-label={`Add ${name}`} tabIndex={-1} className="text-sm text-ink outline-none">
          <BlockStack>
            <p className="text-base/5 font-semibold text-accent-ink [text-box:trim-both_cap_alphabetic]">Spend a {slotName}?</p>
            <AutomationHint ruleKey="slotsOnCast" stop>Adds {adds(level)} to the next damage roll, also with Keep slot. <span className="whitespace-nowrap">Spend slot uses one of {left}</span> {atOnce ? 'right away' : 'with that roll'}.</AutomationHint>
            {switchRow}
          </BlockStack>
          <div className={`mt-1 ${WINDOW_ACTIONS}`}>
            <Button variant="soft" onClick={only === null ? () => setSlot(null) : onClose}>{only === null ? 'Back' : 'Cancel'}</Button>
            <Button variant="soft" onClick={() => add(slot, false)}>Keep slot</Button>
            <Button variant="soft-accent" onClick={() => add(slot, true)}>Spend slot</Button>
          </div>
        </div>
      )}
    </CastPopover>
  );
}
