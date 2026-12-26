// Added for Mistwarden on 2026-12-26.
/**
 * A spell that goes on attacking for a creature with a stat block (Spiritual Weapon): the effect its cast puts on the creature's
 * own token, and the entry that gives the block, in the words of the block's other attacks.
 */

import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { NpcStatBlock } from '@/types';
import type { EffectView } from '@/types/effects';
import { casterEffect } from '@/utils/castEffect';
import { creatureSpellWeapon } from '@/utils/combatRequests';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import type { Effect } from '@/utils/rules/effects/model';
import { spellKey, type SpellMappingRow } from '@/utils/rules/effects/srdSpells';
import type { CreatureCasting } from '../creatureParts';

export interface RunningAttack { name: string; description: string; /** The spell it goes on with. */ spell: string }

/** The caster's own effect of this cast where it gives an attack on later turns; undefined for any other spell. */
export function weaponEffect(cast: CastRequest, mappings: readonly SpellMappingRow[] | undefined): Effect | undefined {
  const effect = casterEffect(cast, mappings);
  return effect && creatureSpellWeapon(effect, 0) ? effect : undefined;
}

const lists = (casting: CreatureCasting, spell: string) =>
  [...casting.atWill, ...casting.perDay, ...casting.levels.flatMap((l) => l.spells)].some((s) => spellKey(s.name) === spellKey(spell));

/** The attacks the spells running on this creature give, with the to hit and the modifier of the list that names the spell, else of its first list. */
export function runningAttacks(effects: readonly EffectView[], casting: readonly CreatureCasting[], statBlock: NpcStatBlock): RunningAttack[] {
  return effects.flatMap(({ effect, pending }) => {
    const spell = effect.source.name;
    const from = casting.find((c) => lists(c, spell)) ?? casting[0];
    if (pending || effect.off || effect.source.kind !== 'spell' || !from || from.attackBonus === null) return [];
    const damage = creatureSpellWeapon(effect, abilityModifier(statBlock.abilities?.[from.ability] ?? 10));
    if (!damage) return [];
    const toHit = `${from.attackBonus < 0 ? '-' : '+'}${Math.abs(from.attackBonus)}`;
    // Written as the block writes its attacks, "8 (1d8 + 4)": utils/combatRequests.ts reads it like any of them.
    const [, count, sides, bonus] = /^(\d+)d(\d+)([+-]\d+)?$/.exec(damage.expression) ?? [];
    const average = Math.max(0, Math.floor((Number(count) * (Number(sides) + 1)) / 2) + Number(bonus ?? 0));
    const dice = damage.expression.replace(/([+-])/, ' $1 ');
    return [{ name: effect.name, spell, description: `Melee Spell Attack: ${toHit} to hit, reach 5 ft., one creature. Hit: ${average} (${dice}) ${damage.type} damage.` }];
  });
}
