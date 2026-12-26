// Added for Mistwarden on 2026-12-22.
/**
 * The effect a cast from the sheet puts on the caster by itself (useSheetActions putInForce).
 *
 * Only for spells that can never be on anyone else (SRD 5.1: range Self, or an effect that rides on the caster), a list written out
 * and checked spell by spell: neither an effect's tone nor a spell's range says it (Bless is beneficial, Thunderwave has range Self).
 * Spells on other creatures wait for a target pick and are never put on the caster instead. Left out on purpose: Fire Shield (needs a
 * choice first), Shield (its reaction card puts it in force).
 */

import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { Effect } from '@/utils/rules/effects/model';
import { spellEffectFor, spellKey, type SpellMappingRow } from '@/utils/rules/effects/srdSpells';

export const CASTER_ONLY_SPELLS: ReadonlySet<string> = new Set([
  'divine favor', "hunter's mark", 'branding smite', 'false life', 'blink', 'time stop', 'blur', 'mislead', 'spiritual weapon', 'delayed blast fireball',
]);

/** The caster's effect of this cast, at the level it is cast at; undefined for a spell not on the list or one cast without its concentration. Also for a cast the server resolves: it puts on nothing that is the caster's own. */
export function casterEffect(cast: CastRequest, mappings: readonly SpellMappingRow[] = []): Effect | undefined {
  if (cast.keepConcentration || !CASTER_ONLY_SPELLS.has(spellKey(cast.name))) return undefined;
  return spellEffectFor(cast.name, mappings, cast.innate?.level ?? cast.slotLevel ?? cast.spellLevel);
}

/** Whether the effect holds against one marked creature (Hunter's Mark). */
export const marksTarget = (effect: Effect): boolean => effect.modifiers.some((m) => m.kind === 'rider' && m.rider.onlyMarked === true);
