// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * The reactions a 5E sheet can take now, as data (model.ts ReactionHook). Pure: the server offers them in a combat
 * event's reaction window (services/combatEvents.ts) and acts the one taken.
 *
 * - A feature's: the modifiers of kind `reaction`, read as every other modifier is (the SRD table by class level, a
 *   listed feature's own effects or its mapping).
 * - A spell's: the `reaction` modifier of the effect the spell has (srdSpells.ts spellEffectFor, the instance's spell
 *   mapping first), for a spell of 1st level or higher the sheet can cast now: prepared, or any it lists for a caster
 *   who knows its spells (fifthEditionPreparedMax). Only with a slot of its level or higher left, and the levels left go with it.
 */

import { fifthEditionPreparedMax, isPrepared } from '../fifthEdition';
import { collectModifiers, type SourcedModifier } from './evaluate';
import type { Effect, ReactionHook } from './model';
import { spellEffectFor, type SpellMappingRow } from './srdSpells';

export interface ReactionOption {
  /** `feature:<name>` or `spell:<name>`, lower case: what `reaction.resolve` names as its `option`. */
  key: string;
  name: string;
  source: 'feature' | 'spell';
  hook: ReactionHook;
  /** A spell's: the slot levels it can be cast with now, lowest first. */
  slotLevels?: number[];
}

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const hasRoom = (raw: unknown): boolean => {
  const slot = rec(raw);
  return typeof slot.total === 'number' && typeof slot.expended === 'number' && slot.total - slot.expended > 0;
};

/** The slot levels of `min` or higher with a slot left, pact slots included, lowest first. */
export function slotLevelsLeft(sheet: unknown, min: number): number[] {
  const casting = rec(rec(sheet).spellcasting);
  const levels = new Set<number>();
  for (let level = Math.max(1, min); level <= 9; level++) if (hasRoom(rec(casting.slots)[String(level)])) levels.add(level);
  const pact = rec(casting.pactSlots);
  if (typeof pact.level === 'number' && pact.level >= min && hasRoom(pact)) levels.add(pact.level);
  return [...levels].sort((a, b) => a - b);
}

/** The reactions the sheet can take when `on` happens to its holder, each once; `mods` are the modifiers it counts (the sheet's own by default). */
export function reactionOptions(sheet: unknown, on: ReactionHook['on'], rows: readonly SpellMappingRow[] = [], mods: readonly SourcedModifier[] = collectModifiers({ sheet })): ReactionOption[] {
  const out: ReactionOption[] = [];
  const add = (option: ReactionOption) => { if (!out.some((o) => o.key === option.key)) out.push(option); };
  // A spell's effect kept on the sheet (put on by hand) is no feature: its reaction is the spell's, below.
  for (const { source, modifier } of mods) {
    if (modifier.kind === 'reaction' && modifier.reaction.on === on && source.kind !== 'spell') {
      add({ key: `feature:${source.name.toLowerCase()}`, name: source.name, source: 'feature', hook: modifier.reaction });
    }
  }
  const spells = rec(rec(sheet).spellcasting).spells;
  if (!Array.isArray(spells)) return out;
  const prepares = fifthEditionPreparedMax(sheet).prepares;
  for (const raw of spells) {
    const spell = rec(raw);
    const name = typeof spell.name === 'string' ? spell.name.trim() : '';
    const level = typeof spell.level === 'number' ? spell.level : 0;
    if (!name || level < 1 || (prepares && !isPrepared(spell as { prepared?: boolean; alwaysPrepared?: boolean }))) continue;
    const found = spellEffectFor(name, rows)?.modifiers.find((m) => m.kind === 'reaction' && m.reaction.on === on);
    const slotLevels = slotLevelsLeft(sheet, level);
    if (found?.kind === 'reaction' && slotLevels.length > 0) add({ key: `spell:${name.toLowerCase()}`, name, source: 'spell', hook: found.reaction, slotLevels });
  }
  return out;
}

/** The effect an `ac` reaction puts on its holder: the bonus to Armor Class for its rounds, under the option's name. */
export function reactionEffect(option: ReactionOption): Effect | null {
  if (option.hook.do !== 'ac') return null;
  return {
    name: option.name, source: { kind: option.source, name: option.name }, duration: { rounds: option.hook.rounds }, tone: 'beneficial',
    modifiers: [{ kind: 'bonus', target: 'ac', amount: option.hook.amount }],
  };
}
