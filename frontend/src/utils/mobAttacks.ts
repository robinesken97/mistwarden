// Added for Mistwarden on 2027-01-01.
/**
 * A crowd that attacks one target without a roll for each (the campaign's `mobAttacks` rule): as many hit as the odds
 * say, rounded down. The needed d20 is the target's Armor Class less the attack bonus; a 1 always misses and a 20 always
 * hits (SRD 5.1, "Rolling 1 or 20").
 */

export const MOB_MAX = 50;

/** The d20 an attack needs to hit, from 2 to 20. */
export const neededRoll = (armorClass: number, attackBonus: number): number => Math.min(20, Math.max(2, armorClass - attackBonus));

/** How many of `attackers` hit. */
export function mobHits(attackers: number, armorClass: number, attackBonus: number): number {
  const count = Math.min(MOB_MAX, Math.max(0, Math.floor(attackers) || 0));
  return Math.floor((count * (21 - neededRoll(armorClass, attackBonus))) / 20);
}

/** The damage of `hits` hits as one roll: every die and every flat number that many times. */
export const repeatDamage = (expression: string, hits: number): string =>
  expression.replace(/(\d*)d(\d+)|(\d+)/gi, (_, count?: string, sides?: string, flat?: string) =>
    (sides ? `${hits * Number(count || 1)}d${sides}` : `${hits * Number(flat)}`));
