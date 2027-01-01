// Added for Mistwarden on 2027-01-01.
/**
 * A crowd that attacks one target without a roll for each (the campaign's `crowdAttacks` rule): as many hit as the odds
 * say, rounded down. The needed d20 is the target's Armor Class less the attack bonus; a 1 always misses and a 20 always
 * hits (SRD 5.1, "Rolling 1 or 20").
 */

export const CROWD_MAX = 50;

/** The most dice one roll takes. */
export const CROWD_DICE_MAX = 100;

/** An attack's text without its other damage ("or 7 (1d10 + 2) slashing damage if used with two hands"): a hit deals one of the two. */
export const withoutOtherDamage = (description: string): string => description.replace(/,?\s+or\s+\d+\s*\([^)]*\)[^,.;]*/gi, '');

/** How many hits of this damage stay within CROWD_DICE_MAX dice in one roll. */
export function mostHits(expression: string): number {
  const dice = [...expression.matchAll(/(\d*)d\d+/gi)].reduce((sum, [, count]) => sum + Number(count || 1), 0);
  return dice ? Math.floor(CROWD_DICE_MAX / dice) : CROWD_MAX;
}

/** The d20 an attack needs to hit, from 2 to 20. */
export const neededRoll = (armorClass: number, attackBonus: number): number => Math.min(20, Math.max(2, armorClass - attackBonus));

/** How many of `attackers` hit. */
export function crowdHits(attackers: number, armorClass: number, attackBonus: number): number {
  const count = Math.min(CROWD_MAX, Math.max(0, Math.floor(attackers) || 0));
  return Math.floor((count * (21 - neededRoll(armorClass, attackBonus))) / 20);
}

/** The damage of `hits` hits as one roll: every die and every flat number that many times. */
export const repeatDamage = (expression: string, hits: number): string =>
  expression.replace(/(\d*)d(\d+)|(\d+)/gi, (_, count?: string, sides?: string, flat?: string) =>
    (sides ? `${hits * Number(count || 1)}d${sides}` : `${hits * Number(flat)}`));
