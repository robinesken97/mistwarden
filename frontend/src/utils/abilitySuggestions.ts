// Added for Mistwarden on 2027-01-02.
/** What the six abilities are for, in words a beginner knows, and a first spread for each class of the SRD 5.1. */
import { ABILITIES, POINT_BUY_BUDGET, POINT_BUY_COST, STANDARD_ARRAY, pointBuySpent, type AbilityMethod } from '@/utils/characterBuilder';
import type { Ability } from '@/utils/levelUp';

type Scores = Record<Ability, number>;
interface Tip { /** From the highest score to the lowest. */ order: readonly Ability[]; /** Why the first one comes first. */ why: string; spells?: boolean }

const tip = (order: readonly Ability[], why: string, spells?: boolean): Tip => ({ order, why, spells });
const SPELLS = (name: string) => `it makes a ${name}’s spells stronger`;

export const CLASS_ABILITIES: Readonly<Record<string, Tip>> = {
  barbarian: tip(['strength', 'constitution', 'dexterity', 'wisdom', 'charisma', 'intelligence'], 'a Barbarian hits more often and harder with it'),
  bard: tip(['charisma', 'dexterity', 'constitution', 'wisdom', 'intelligence', 'strength'], SPELLS('Bard'), true),
  cleric: tip(['wisdom', 'constitution', 'dexterity', 'strength', 'charisma', 'intelligence'], SPELLS('Cleric'), true),
  druid: tip(['wisdom', 'constitution', 'dexterity', 'intelligence', 'charisma', 'strength'], SPELLS('Druid'), true),
  fighter: tip(['strength', 'constitution', 'dexterity', 'wisdom', 'charisma', 'intelligence'], 'a Fighter hits more often and harder with it. For bows and light blades it is Dexterity'),
  monk: tip(['dexterity', 'wisdom', 'constitution', 'strength', 'charisma', 'intelligence'], 'a Monk strikes and dodges with it'),
  paladin: tip(['strength', 'charisma', 'constitution', 'wisdom', 'dexterity', 'intelligence'], 'a Paladin hits more often and harder with it. Charisma comes next, for the spells'),
  ranger: tip(['dexterity', 'wisdom', 'constitution', 'strength', 'intelligence', 'charisma'], 'a Ranger shoots and dodges with it. Wisdom comes next, for the spells'),
  rogue: tip(['dexterity', 'constitution', 'wisdom', 'charisma', 'intelligence', 'strength'], 'a Rogue attacks, hides and dodges with it'),
  sorcerer: tip(['charisma', 'constitution', 'dexterity', 'wisdom', 'intelligence', 'strength'], SPELLS('Sorcerer'), true),
  warlock: tip(['charisma', 'constitution', 'dexterity', 'wisdom', 'intelligence', 'strength'], SPELLS('Warlock'), true),
  wizard: tip(['intelligence', 'constitution', 'dexterity', 'wisdom', 'charisma', 'strength'], SPELLS('Wizard'), true),
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The class's main ability and a sentence on why; undefined for a class of somebody's own. */
export function mainAbility(className: string | undefined): { ability: Ability; why: string } | undefined {
  const t = CLASS_ABILITIES[className?.trim().toLowerCase() ?? ''];
  return t && { ability: t.order[0], why: `${capital(t.order[0])} matters most: ${t.why}.` };
}

const USES: Readonly<Record<Ability, readonly [string, string]>> = {
  strength: ['Melee attacks', 'climbing and lifting'], dexterity: ['Armor Class and bows', 'stealth'], constitution: ['Hit points', 'holding out'],
  intelligence: ['Knowledge', 'finding clues'], wisdom: ['A strong will', 'noticing things'], charisma: ['Persuading', 'bluffing'],
};
/** One line for each ability, the class's main one first. */
export function abilityUses(className: string | undefined): Array<readonly [Ability, string]> {
  const t = CLASS_ABILITIES[className?.trim().toLowerCase() ?? ''];
  const main = t?.order[0];
  return [...ABILITIES].sort((a, b) => Number(b === main) - Number(a === main))
    .map((a) => [a, `${a === main && t?.spells ? 'Your spells' : USES[a][0]}, ${USES[a][1]}.`]);
}

/**
 * The scores to begin with: Point Buy raises what is left to pay for and lowers nothing; the standard array and rolls are placed only
 * while they stand as the method set them (`placed`). Null where nothing is open or the class is somebody's own.
 */
export function suggestScores(className: string | undefined, method: AbilityMethod, base: Scores, set: readonly number[]): Scores | null {
  const t = CLASS_ABILITIES[className?.trim().toLowerCase() ?? ''];
  if (!t || method === 'manual') return null;
  if (method !== 'pointBuy') {
    const sorted = [...set].sort((a, b) => b - a);
    if (sorted.length !== 6 || ABILITIES.some((a, i) => base[a] !== sorted[i])) return null;
    const next = Object.fromEntries(t.order.map((a, i) => [a, sorted[i]])) as Scores;
    return ABILITIES.some((a) => next[a] !== base[a]) ? next : null;
  }
  const next = { ...base };
  t.order.forEach((a, i) => {
    while (next[a] < STANDARD_ARRAY[i] && pointBuySpent(next) - POINT_BUY_COST[next[a]] + POINT_BUY_COST[next[a] + 1] <= POINT_BUY_BUDGET) next[a] += 1;
  });
  return ABILITIES.some((a) => next[a] !== base[a]) ? next : null;
}

/** Why a point-buy score cannot go one further; empty where it can. */
export function pointBuyStop(base: Scores, ability: Ability, delta: 1 | -1, origin: string): string {
  const next = base[ability] + delta;
  if (next < 8) return '8 is the lowest score you can have here.';
  if (next > 15) return `15 is the most before your ${origin} bonus.`;
  const more = POINT_BUY_COST[next] - POINT_BUY_COST[base[ability]];
  const left = POINT_BUY_BUDGET - pointBuySpent(base);
  return more > left ? `${next} costs ${more} more ${more === 1 ? 'point' : 'points'}, you have ${left}.` : '';
}
