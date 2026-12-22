// Added for Mistwarden on 2026-12-22.
/**
 * What a smite's Add asks before it puts its dice on the next damage roll: the slot level (the Cast button's menu), and on suggest
 * whether the app spends the slot then. Nothing is spent here: the damage roll does that. A smite's dice against some creature types
 * stand under it as a switch: on where the app knows the target's type, else set by hand (the players are not sent it).
 */

import { spellSymbol } from '@/utils/libraryRowContent';
import { useState, type RefObject } from 'react';
import { levelName, remainingSlots, spendsOnCast } from '@/utils/sheetMechanics';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { BlockStack, AutomationHint, Button } from '@/components/ui';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import CastMenu, { type CastRow } from './castMenu';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { DiceFigure } from './attackParts';
import CastPopover from './CastPopover';
import { CAP } from '../sheetStyle';

interface SlotAddProps {
  anchor: RefObject<HTMLElement | null>;
  name: string;
  sheet: FifthEditionCharacterData;
  mode: ReturnType<typeof spendsOnCast>;
  levels: ReadonlyArray<{ level: number; left: number }>;
  /** What the rider adds with a slot of this level. */
  what: (level: number) => CastRow['what'];
  /** The dice a slot of this level puts on the roll, with their damage type. */
  adds: (level: number) => React.ReactNode;
  onAdd: (slot: { level: number; spend: boolean }) => void;
  onClose: () => void;
  versus?: { types: readonly string[]; dice: string; on: boolean; onChange: (on: boolean) => void };
}

export default function SlotAdd({ anchor, name, sheet, mode, levels, what, adds, onAdd, onClose, versus }: SlotAddProps) {
  const only = levels.length === 1 ? levels[0].level : null;
  // On suggest one level goes straight to the question; else the menu stands, also with one row (it has the switch).
  const [level, setLevel] = useState<number | null>(mode === 'ask' ? only : null);
  // The pact slots free at a level: one of them goes first (sheetAfterCast), so the count and the question name them.
  const pactLeft = (at: number) => (sheet.spellcasting?.pactSlots?.level === at ? remainingSlots(sheet, 'pact') : 0);
  const leftAt = (at: number, left: number) => {
    const pact = pactLeft(at);
    return !pact ? `${left} left` : pact === left ? `${left} pact left` : `${pact} pact + ${left - pact} left`;
  };
  const slotName = level === null ? '' : `${levelName(level).replace(' level', '-level')}${pactLeft(level) ? ' pact' : ''} slot`;
  const left = level === null ? 0 : pactLeft(level) || (levels.find((l) => l.level === level)?.left ?? 0);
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
  // In the menu it stands in the levels' columns: its dice in theirs, the plus before them.
  const menuSwitch = versus && (
    <>
    {/* The line apart from the row: a margin on the row's subgrid would move its columns. */}
    <div aria-hidden className="col-span-full mt-u6 border-t border-hairline max-sm:mx-3" />
    <div className="col-span-full grid min-h-11 grid-cols-subgrid items-center pt-u6">
      <span className={`col-span-2 col-start-2 mx-1.5 text-base ${CAP}`}>{against}</span>
      <span className={`col-start-4 justify-self-end text-sm font-medium text-ink-muted ${CAP}`}>+</span>
      <span className={`col-start-5 justify-self-center text-base whitespace-nowrap [&_[data-dice-term]]:tabular-nums ${CAP}`}><DiceFigure dice={versus.dice} /></span>
      <span className="col-span-2 col-start-7 mx-1.5 flex justify-self-end">{toggle}</span>
    </div>
    </>
  );
  return (
    <CastPopover anchor={anchor} title={name} symbol={spellSymbol({ name })} menu={level === null} shows={level === null ? 'menu' : 'slot'} onClose={onClose}>
      {level === null ? (
        <>
          <CastMenu name={name} verb="Add" rows={levels.map((l) => ({ choice: l.level, label: levelName(l.level), what: what(l.level), left: leftAt(l.level, l.left) }))} foot={menuSwitch}
            onChoose={(choice) => (mode === 'ask' ? setLevel(choice as number) : onAdd({ level: choice as number, spend: mode === 'spend' }))} />
          {mode === 'spend' && <p className={`mt-u12 mb-u12 px-3 text-sm text-ink-muted max-sm:mb-u6 max-sm:px-0 ${CAP}`}>The slot is spent with the damage roll.</p>}
        </>
      ) : (
        <div data-autofocus role="group" aria-label={`Add ${name}`} tabIndex={-1} className="text-sm text-ink outline-none">
          <BlockStack>
            <p className="text-base/5 font-semibold text-accent-ink [text-box:trim-both_cap_alphabetic]">Spend a {slotName}?</p>
            <AutomationHint ruleKey="slotsOnCast" stop>Adds {adds(level)} to the next damage roll, also with Keep slot. <span className="whitespace-nowrap">Spend slot uses one of {left}</span> with that roll.</AutomationHint>
            {switchRow}
          </BlockStack>
          <div className={`mt-1 ${WINDOW_ACTIONS}`}>
            <Button variant="soft" onClick={only === null ? () => setLevel(null) : onClose}>{only === null ? 'Back' : 'Cancel'}</Button>
            <Button variant="soft" onClick={() => onAdd({ level, spend: false })}>Keep slot</Button>
            <Button variant="soft-accent" onClick={() => onAdd({ level, spend: true })}>Spend slot</Button>
          </div>
        </div>
      )}
    </CastPopover>
  );
}
