// Added for Mistwarden on 2026-12-25.
/**
 * The attack rolls a trap makes as its card is resolved (SRD 5.1, "Traps": "a trap that makes an attack roll"; Poison
 * Darts: "Each dart makes a ranged attack with a +8 bonus against a random target within 10 feet of the pressure plate").
 *
 * - d20 + the trap's bonus against the creature's Armor Class (combatEvents.ts armorClassOf): a 20 hits and doubles the
 *   dice, a 1 misses. Sight gives neither advantage nor disadvantage. Cover is not weighed: the DM's to judge.
 * - `trigger`: `count` rolls at the creature the card is for. `random`: each roll picks one creature within `rangeFt` of
 *   the trap, as a burst finds them (areaTriggers.ts targetsOf), the same one again if it falls so.
 * - What a hit deals is areaZones.ts zoneDamage's, once for each hit.
 * - `manual` rolls nothing and says what is owed. Without a known Armor Class the total is told, and the DM decides.
 *
 * Every roll is a secret one of the DM's: it holds the bonus, its number tells how many attacks there are, and a miss
 * names a creature the players may not be sent. A player learns of a hit by the damage, as of any trap's.
 */

import type { Server } from 'socket.io';
import type { MapArea } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { ABILITY_LABELS, formatModifier } from '../utils/rules/fifthEdition';
import { attackResult, keptD20 } from '../utils/rules/combatResolve';
import type { CombatOutcome } from '../utils/rules/effects/combatEvent';
import type { AbilityKey } from '../utils/rules/effects/model';
import type { TrapAttack } from '../validators/areas';
import type { Token } from '../websocket/shared';
import { frameOf } from './areaZones';
import { targetsOf } from './areaTriggers';
import { armorClassOf } from './combatEvents';
import { gmRoller, rollForMember } from './dice';
import { tellGms } from './falls';

/** One attack roll, as `trigger.resolved` tells the DMs of it. */
export interface TrapAttackRoll {
  tokenId: string;
  name: string;
  /** The d20. */
  face: number | null;
  total: number;
  ac: number | null;
  /** Null where the Armor Class is not known: the DM's call. */
  outcome: CombatOutcome | null;
}

const attackOf = (area: Pick<MapArea, 'attack'>) => (area.attack as unknown as TrapAttack | null) ?? null;

/** Whether each of a trap's attacks picks its creature at random. */
export const isRandomAttack = (area: Pick<MapArea, 'attack'>): boolean => attackOf(area)?.targets === 'random';

/** What a hit deals, for the DM who deals it by hand. */
function hitText(area: MapArea): string {
  const left = (onSave: string | null) => (area.saveAbility && onSave ? { half: ' (half on a success)', none: ' (none on a success)', full: ' (whatever the save)' }[onSave] ?? '' : '');
  const part = (dice: string | null, type: string | null, onSave: string | null) => (dice ? [`${dice}${type ? ` ${type}` : ''} damage${left(onSave)}`] : []);
  return [
    ...part(area.damage, area.damageType, area.damageOnSave), ...part(area.extraDamage, area.extraDamageType, area.extraDamageOnSave),
    ...(area.conditionAlways ? [area.conditionAlways] : []),
    ...(area.saveAbility ? [`${ABILITY_LABELS[area.saveAbility as AbilityKey]} saving throw${area.saveDc === null ? '' : `, DC ${area.saveDc}`}${area.condition ? `: ${area.condition} on a failure` : ''}`] : []),
  ].join('; ') || 'nothing';
}

/** Roll a trap's attacks: the rolls in order, and the hits to deal. `aimed`: the creature the card is for, as it was then. */
export async function trapAttacks(io: Server, campaignId: string, area: MapArea, name: string, mode: 'auto' | 'suggest' | 'manual', aimed: Token | null): Promise<{ attacks: TrapAttackRoll[]; hits: Array<{ token: Token; critical: boolean }> }> {
  const none = { attacks: [], hits: [] };
  const attack = attackOf(area);
  const map = attack && await prisma.map.findFirst({ where: { id: area.mapId, campaignId }, include: { campaign: { select: { gameSystem: true, rules: true } } } });
  if (!attack || !map) return none;
  const tokens = readTokens(map.tokens);
  const random = attack.targets === 'random';
  const at = random
    ? targetsOf({ ...area, burstFt: attack.rangeFt ?? null }, null, tokens, frameOf(map, map.campaign.gameSystem, map.campaign.rules))
    // Where it stands now; as it was, where it is gone from the map.
    : aimed ? [tokens.find((t) => t.id === aimed.id) ?? aimed] : [];
  const roller = mode === 'manual' ? null : await gmRoller(campaignId);
  const rolls = `${attack.count} attack roll${attack.count === 1 ? '' : 's'} at ${formatModifier(attack.bonus)}`;
  if (at.length === 0) {
    await tellGms(campaignId, name, `${name}: ${rolls}, and nobody within ${attack.rangeFt} feet to hit.`, aimed?.id);
    return none;
  }
  if (!roller) {
    await tellGms(campaignId, name, `${name}: make ${rolls}, ${random ? `each at a creature picked at random within ${attack.rangeFt} feet` : `at ${at[0].name}`}. A hit: ${hitText(area)}.`, random ? aimed?.id : at[0].id);
    return none;
  }
  const classes = new Map<string, number | null>();
  const attacks: TrapAttackRoll[] = [];
  const hits: Array<{ token: Token; critical: boolean }> = [];
  for (let i = 0; i < attack.count; i++) {
    const token = at[Math.floor(Math.random() * at.length)];
    if (!classes.has(token.id)) classes.set(token.id, await armorClassOf(campaignId, token));
    const ac = classes.get(token.id) ?? null;
    // No token goes with the roll: it is the trap's, and the creature's own reroll rules are not for it.
    const rolled = await rollForMember(io, roller, { expression: `1d20${formatModifier(attack.bonus)}`, characterName: name, purpose: `${name} attack`, label: `${name} against ${token.name}`.slice(0, 200), kind: 'attack', secret: true });
    if (!rolled.ok) throw new Error(rolled.error);
    const face = keptD20(rolled.roll.breakdown);
    const total = rolled.roll.result;
    const { outcome, critical } = attackResult({ total, face }, ac);
    attacks.push({ tokenId: token.id, name: token.name, face, total, ac, outcome });
    if (outcome === 'hit') hits.push({ token, critical });
    if (outcome === null) await tellGms(campaignId, name, `${name}: ${total} to hit ${token.name}, whose Armor Class is not known. Compare it by hand; a hit: ${hitText(area)}.`, token.id);
  }
  return { attacks, hits };
}
