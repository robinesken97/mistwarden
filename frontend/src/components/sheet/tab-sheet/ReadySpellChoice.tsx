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
import { awaitsPreparing, spellCostKind } from '@/utils/rules/fifthEdition';
import { castSlots, levelName } from '@/utils/sheetMechanics';
import { linkRows, spellsRows, type SpellsRow as Row } from '../tab-spells/model';
import RuleText from '@/components/ui/RuleText';

export interface ReadySpell { id?: string; name: string; slotLevel?: number }

export default function ReadySpellChoice({ sheet, campaignId, value, onChange }: { sheet: FifthEditionCharacterData; campaignId: string | null; value: ReadySpell | null; onChange: (spell: ReadySpell | null) => void }) {
  const { linked } = useLinkedSpells(campaignId, linkRows(sheet));
  // A row whose casting time nobody wrote stays offered: the server says what does not fit.
  const castable = spellsRows(sheet, linked).filter((row) => { const time = castingTimeOf(row); return (!time || spellCostKind(time) === 'action') && !awaitsPreparing(sheet, row.spell, row.linked?.classes); });
  // One row per name and way: a feature's use (one left before a spent one, which cannot be chosen) and a slot, told to the server by `slotLevel` alone.
  const slotted = (row: Row) => !row.innate && row.spell.level > 0;
  const spent = (row: Row) => !!row.innate?.uses && row.innate.uses.used >= row.innate.uses.max;
  const same = (a: Row, b: Row) => a.spell.name.toLowerCase() === b.spell.name.toLowerCase();
  const left = castable.filter((row) => !spent(row) || !castable.some((other) => same(other, row) && !spent(other)));
  const rows = left.filter((row, i) => left.findIndex((other) => same(other, row) && slotted(other) === slotted(row)) === i);
  if (rows.length === 0) return null;
  const keyOf = (name: string, slot: boolean) => `${slot ? 'slot' : 'free'}:${name}`;
  const rowKey = (row: Row) => keyOf(row.spell.name, slotted(row));
  const chosenKey = value ? keyOf(value.name, value.slotLevel !== undefined) : '';
  const label = (row: Row) => (spent(row) ? `${row.spell.name} (use spent)` : rows.some((other) => other !== row && same(other, row)) ? `${row.spell.name} (${slotted(row) ? 'spell slot' : 'free use'})` : row.spell.name);
  const chosen = rows.find((row) => rowKey(row) === chosenKey);
  const levels = (level: number) => [...new Set(castSlots(sheet, level, false).map((slot) => slot.level))];
  const pick = (key: string) => {
    const row = rows.find((r) => rowKey(r) === key);
    const slotLevel = row && slotted(row) ? levels(row.spell.level)[0] ?? row.spell.level : undefined;
    onChange(row ? { ...(row.linked?.id && { id: row.linked.id }), name: row.spell.name, ...(slotLevel !== undefined && { slotLevel }) } : null);
  };
  const slots = chosen && value?.slotLevel !== undefined ? levels(chosen.spell.level) : [];
  const held = sheet.concentration?.spell;
  return (
    <>
      <span className="flex flex-wrap gap-3">
        <Select aria-label="Spell to ready" value={chosenKey} onChange={(e) => pick(e.target.value)}>
          <option value="">No spell</option>
          {rows.map((row) => <option key={rowKey(row)} value={rowKey(row)} disabled={spent(row)}>{label(row)}</option>)}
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
