// Added for Mistwarden on 2026-12-25.
/**
 * The spell cast with Ready (SRD 5.1): the sheet's spells with a casting time of 1 action, and the slot it takes. Its slot is
 * spent and its concentration begins as it is readied, which the line under it says.
 */

import { Hint } from '@/components/ui';
import { Select } from '@/components/ui/Select';
import { useLinkedSpells } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { castingTimeOf } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { isPrepared, spellCostKind } from '@/utils/rules/fifthEdition';
import { castSlots, levelName } from '@/utils/sheetMechanics';
import { linkRows, spellsRows } from '../tab-spells/model';
import RuleText from '@/components/ui/RuleText';

export interface ReadySpell { id?: string; name: string; slotLevel?: number }

export default function ReadySpellChoice({ sheet, campaignId, value, onChange }: { sheet: FifthEditionCharacterData; campaignId: string | null; value: ReadySpell | null; onChange: (spell: ReadySpell | null) => void }) {
  const { linked } = useLinkedSpells(campaignId, linkRows(sheet));
  // A row whose casting time nobody wrote stays offered: the server says what does not fit.
  const castable = spellsRows(sheet, linked).filter((row) => { const time = castingTimeOf(row); return (!time || spellCostKind(time) === 'action') && (row.spell.level === 0 || !!row.innate || isPrepared(row.spell)); });
  // One row per name: a feature's free use while one is left, then the slot.
  const free = (row: (typeof castable)[number]) => (!row.innate ? 1 : !row.innate.uses || row.innate.uses.used < row.innate.uses.max ? 0 : 2);
  const rows = castable.filter((row) => !castable.some((other) => other.spell.name === row.spell.name && (free(other) < free(row) || (free(other) === free(row) && castable.indexOf(other) < castable.indexOf(row)))));
  if (rows.length === 0) return null;
  const chosen = rows.find((row) => row.spell.name === value?.name);
  const levels = (level: number) => [...new Set(castSlots(sheet, level, false).map((slot) => slot.level))];
  const pick = (name: string) => {
    const row = rows.find((r) => r.spell.name === name);
    const slotLevel = row && !row.innate && row.spell.level > 0 ? levels(row.spell.level)[0] ?? row.spell.level : undefined;
    onChange(row ? { ...(row.linked?.id && { id: row.linked.id }), name, ...(slotLevel !== undefined && { slotLevel }) } : null);
  };
  const slots = chosen && value?.slotLevel !== undefined ? levels(chosen.spell.level) : [];
  const held = sheet.concentration?.spell;
  return (
    <>
      <span className="flex flex-wrap gap-3">
        <Select aria-label="Spell to ready" value={value?.name ?? ''} onChange={(e) => pick(e.target.value)}>
          <option value="">No spell</option>
          {rows.map((row) => <option key={row.spell.name} value={row.spell.name}>{row.spell.name}</option>)}
        </Select>
        {slots.length > 1 && (
          <Select aria-label="Slot for the readied spell" value={String(value!.slotLevel)} onChange={(e) => onChange({ ...value!, slotLevel: Number(e.target.value) })}>
            {slots.map((level) => <option key={level} value={level}>{levelName(level)}</option>)}
          </Select>
        )}
      </span>
      {value && <Hint><RuleText text={`${value.slotLevel === undefined ? 'It is held by concentration' : 'Its slot is spent now and it is held by concentration'} until your next turn.${held ? ` Ends the concentration on ${held}.` : ''}`} /></Hint>}
    </>
  );
}
