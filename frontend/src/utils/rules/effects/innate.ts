// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * Spells a feature lets the sheet cast without a slot: the modifiers of kind
 * `spell` (model.ts), read the way every other modifier is, from the SRD
 * table, a listed feature's own effects or an instance mapping's copy.
 *
 * What the sheet stores is only what the player changes (`spellcasting.innate`,
 * as rows keyed `${feature}|${spell or pick id}` lower case): the uses spent, and the
 * spell picked for a `pick` (Signature Spell). Which spells there are, from
 * which level, and how many uses, is read from the mapping every time.
 */

import { collectSheetFeatures } from '../../featureEntries';
import { namedLeft } from './dice';
import { sheetModifiers, type SourcedModifier } from './evaluate';
import { formulaValue } from './formula';
import type { AbilityKey } from './model';
import { costAmount, costPayerNames, pactMagicSlots, sheetClassLevels, slotChips, type FeatureRecharge } from '../fifthEdition';

export interface InnateState { used?: number; spell?: string }

export interface InnateSpell {
  /** Where its uses and its pick are stored. */
  key: string;
  /** The feature that gives it ("Infernal Legacy"). */
  source: string;
  /** The spell's name; null while a pick is not made. */
  spell: string | null;
  /** The level it is cast at; 0 for a cantrip. Absent where the mapping stores none (older versions, the at-will options): the spell's own, by name. */
  level?: number;
  concentration: boolean;
  /** It may be cast with a spell slot too. */
  slotsToo?: true;
  /** It is cast only as a ritual. */
  ritualOnly?: true;
  /** The casting ability of its DC and attack; the sheet's own where absent. */
  ability?: AbilityKey;
  /** The class it is a spell of, whose ability it is cast with (spellAbility.ts). */
  class?: string;
  /** Its own count; absent for a spell cast at will. With a `cost`: the casts what is left pays for. */
  uses?: { max: number; used: number; recharge: FeatureRecharge };
  /** What each cast takes, from the first of `names` on the sheet (dice.ts namedCostAfter), and what that has left. */
  cost?: { names: string[]; amount: number; left: number };
  /** Each cast takes a warlock slot too: a pact slot, or a slot of this level on a sheet from before those were kept apart. */
  pactSlot?: 'pact' | number;
  /** Set where the player chooses the spell. */
  pick?: { id: string; level: number; list?: string; lists?: string[]; schools?: string[]; names?: string[] };
}

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The stored uses and picks, read defensively. */
export function innateState(sheet: unknown): Record<string, InnateState> {
  const raw = rec(rec(sheet).spellcasting).innate;
  return Object.fromEntries((Array.isArray(raw) ? raw : []).flatMap((row) => {
    const { key, used, spell } = rec(row);
    return typeof key === 'string' ? [[key, { ...(typeof used === 'number' && Number.isFinite(used) && used > 0 && { used: Math.floor(used) }), ...(typeof spell === 'string' && spell.trim() && { spell: spell.trim() }) }]] : [];
  }));
}

export const innateKey = (source: string, id: string): string => `${source}|${id}`.toLowerCase();

/** The warlock slots a sheet has: the pact slots kept apart, else those of the warlock's slot level among the others, else the highest there are. */
function warlockSlot(sheet: unknown): { pool: 'pact' | number; level?: number } {
  const chips = slotChips(sheet);
  const pact = chips.find((c) => c.label === 'Pact');
  const level = pactMagicSlots(sheetClassLevels(sheet).find((c) => c.name.trim().toLowerCase() === 'warlock')?.level ?? 0)?.level;
  const chip = pact ?? chips.find((c) => c.level === level) ?? chips[chips.length - 1];
  return chip ? { pool: pact ? 'pact' : chip.level, level: chip.level } : { pool: 'pact' };
}

/** The sheet's innate spells, in the order its features give them, those whose minimum level the character has reached. */
export function innateSpells(sheet: unknown, mods: readonly SourcedModifier[] = sheetModifiers(sheet)): InnateSpell[] {
  const stored = innateState(sheet);
  const level = formulaValue({ totalLevel: true }, sheet);
  const replaced = new Set(mods.flatMap(({ modifier: m }) => (m.kind === 'spell' && m.inPlaceOf ? [innateKey(m.inPlaceOf, m.spell ?? m.pick?.id ?? '')] : [])));
  return mods.flatMap(({ source, modifier: m }): InnateSpell[] => {
    const id = m.kind === 'spell' ? m.spell ?? m.pick?.id : undefined;
    if (m.kind !== 'spell' || !id || (m.minLevel !== undefined && level < m.minLevel)) return [];
    const from = m.inPlaceOf ?? source.name;
    const key = innateKey(from, id);
    if (!m.inPlaceOf && replaced.has(key)) return [];
    const cost = m.cost && { names: costPayerNames(m.cost), amount: costAmount(m.cost, sheet), left: namedLeft(collectSheetFeatures(sheet), costPayerNames(m.cost), sheet) ?? 0 };
    const slot = m.pactSlot && warlockSlot(sheet);
    const max = m.uses ? Math.max(0, formulaValue(m.uses.max, sheet)) : 0;
    if (m.uses && max < 1) return []; // a count of none casts nothing
    return [{
      key, source: from, spell: m.spell ?? stored[key]?.spell ?? null, level: (slot && slot.level) ?? m.level ?? m.pick?.level, concentration: m.concentration === true,
      ...(m.ability && { ability: m.ability }),
      ...(m.class && { class: m.class }),
      ...(m.slotsToo && { slotsToo: true as const }),
      ...(m.ritualOnly && { ritualOnly: true as const }),
      ...(m.uses && { uses: { max, used: Math.min(max, stored[key]?.used ?? 0), recharge: m.uses.recharge } }),
      ...(cost && { cost, uses: { max: Math.floor(cost.left / cost.amount), used: 0, recharge: 'none' as const } }),
      ...(slot && { pactSlot: slot.pool }),
      ...(m.pick && { pick: m.pick }),
    }];
  });
}
