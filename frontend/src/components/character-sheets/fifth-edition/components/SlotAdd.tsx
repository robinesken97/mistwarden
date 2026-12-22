// Added for Mistwarden on 2026-12-22.
/**
 * What a smite's Add asks before it puts its dice on the next damage roll: the slot level (the Cast button's menu), and on suggest
 * whether the app spends the slot then. Nothing is spent here: the damage roll does that.
 */

import { useState, type RefObject } from 'react';
import { levelName, remainingSlots, spendsOnCast } from '@/utils/sheetMechanics';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { BlockStack, AutomationHint, Button } from '@/components/ui';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import CastMenu, { type CastRow } from './castMenu';
import CastPopover from './CastPopover';

interface SlotAddProps {
  anchor: RefObject<HTMLElement | null>;
  name: string;
  sheet: FifthEditionCharacterData;
  mode: ReturnType<typeof spendsOnCast>;
  levels: ReadonlyArray<{ level: number; left: number }>;
  /** What the rider adds with a slot of this level. */
  what: (level: number) => CastRow['what'];
  onAdd: (slot: { level: number; spend: boolean }) => void;
  onClose: () => void;
}

export default function SlotAdd({ anchor, name, sheet, mode, levels, what, onAdd, onClose }: SlotAddProps) {
  const only = levels.length === 1 ? levels[0].level : null;
  const [level, setLevel] = useState<number | null>(only);
  // The pact slots free at a level: one of them goes first (sheetAfterCast), so the count and the question name them.
  const pactLeft = (at: number) => (sheet.spellcasting?.pactSlots?.level === at ? remainingSlots(sheet, 'pact') : 0);
  const leftAt = (at: number, left: number) => {
    const pact = pactLeft(at);
    return !pact ? `${left} left` : pact === left ? `${left} pact left` : `${pact} pact + ${left - pact} left`;
  };
  const slotName = level === null ? '' : `${levelName(level).replace(' level', '-level')}${pactLeft(level) ? ' pact' : ''} slot`;
  const left = level === null ? 0 : pactLeft(level) || (levels.find((l) => l.level === level)?.left ?? 0);
  return (
    <CastPopover anchor={anchor} title={name} subtitle={level === null ? undefined : levelName(level)} menu={level === null} shows={level === null ? 'menu' : 'slot'} onClose={onClose}>
      {level === null ? (
        <CastMenu name={name} verb="Add" rows={levels.map((l) => ({ choice: l.level, label: levelName(l.level), what: what(l.level), left: leftAt(l.level, l.left) }))}
          onChoose={(choice) => (mode === 'ask' ? setLevel(choice as number) : onAdd({ level: choice as number, spend: mode === 'spend' }))} />
      ) : (
        <div data-autofocus role="group" aria-label={`Add ${name}`} tabIndex={-1} className="text-sm text-ink outline-none">
          <BlockStack>
            <p className="text-base/5 font-semibold text-accent-ink [text-box:trim-both_cap_alphabetic]">Spend a {slotName}?</p>
            <AutomationHint ruleKey="slotsOnCast" stop><span className="whitespace-nowrap">Spends 1 of {left} {slotName}s</span> with the damage roll. The app asks first.</AutomationHint>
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
