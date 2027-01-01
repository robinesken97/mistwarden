// Added for Mistwarden on 2027-01-01.
/**
 * What a challenge rating gives a creature in the NPC editor.
 *
 * `xpForCr`: the SRD 5.1 experience points by challenge rating (as CR_XP in the backend's services/creatureSeed.ts).
 * `typicalFor`: Mistwarden's own figures, worked out from the creatures of the SRD 5.1 (CC BY 4.0): for each rating the
 * median Armor Class, hit points, best attack bonus, damage of the strongest attack times its Multiattack, and highest
 * save DC, smoothed so that none falls as the rating rises; ratings with no creature lie between their neighbours.
 */

import type { NpcStatBlock } from '@/types';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import { changeAbilitiesOrRating } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';

const XP: Readonly<Record<string, number>> = {
  '0': 10, '1/8': 25, '1/4': 50, '1/2': 100, '1': 200, '2': 450, '3': 700, '4': 1100, '5': 1800, '6': 2300, '7': 2900, '8': 3900,
  '9': 5000, '10': 5900, '11': 7200, '12': 8400, '13': 10000, '14': 11500, '15': 13000, '16': 15000, '17': 18000, '18': 20000,
  '19': 22000, '20': 25000, '21': 33000, '22': 41000, '23': 50000, '24': 62000, '25': 75000, '26': 90000, '27': 105000,
  '28': 120000, '29': 135000, '30': 155000,
};

/** [Armor Class, hit points, to hit, damage a round, save DC]. */
const TYPICAL: Readonly<Record<string, readonly [number, number, number, number, number]>> = {
  '0': [11, 3, 2, 1, 10],
  '1/8': [12, 9, 4, 4, 11],
  '1/4': [12, 13, 4, 5, 11],
  '1/2': [12, 22, 4, 8, 11],
  '1': [12, 26, 4, 10, 12],
  '2': [13, 45, 5, 11, 13],
  '3': [13, 58, 5, 12, 13],
  '4': [13, 85, 5, 12, 13],
  '5': [15, 95, 7, 26, 15],
  '6': [15, 112, 7, 27, 15],
  '7': [16, 127, 7, 43, 15],
  '8': [16, 136, 7, 43, 15],
  '9': [17, 155, 9, 43, 16],
  '10': [17, 157, 9, 43, 17],
  '11': [17, 164, 9, 43, 17],
  '12': [17, 164, 9, 43, 17],
  '13': [17, 178, 11, 49, 18],
  '14': [18, 184, 11, 49, 18],
  '15': [19, 210, 12, 49, 19],
  '16': [19, 210, 12, 49, 19],
  '17': [19, 256, 14, 54, 20],
  '18': [19, 259, 14, 54, 20],
  '19': [19, 262, 14, 54, 20],
  '20': [20, 298, 14, 54, 21],
  '21': [21, 298, 15, 54, 22],
  '22': [22, 415, 16, 63, 23],
  '23': [22, 481, 16, 63, 23],
  '24': [22, 546, 17, 63, 23],
  '25': [23, 568, 17, 83, 23],
  '26': [23, 589, 18, 102, 23],
  '27': [24, 611, 18, 122, 23],
  '28': [24, 633, 18, 141, 23],
  '29': [25, 654, 19, 161, 23],
  '30': [25, 676, 19, 180, 23],
};

export interface Typical { ac: number; hp: number; toHit: number; damage: number; saveDc: number }

export const xpForCr = (cr: string | undefined): number | undefined => (cr === undefined ? undefined : XP[cr]);

export function typicalFor(cr: string | undefined): Typical | null {
  const row = cr === undefined ? undefined : TYPICAL[cr];
  return row ? { ac: row[0], hp: row[1], toHit: row[2], damage: row[3], saveDc: row[4] } : null;
}

/**
 * The stat block with its challenge rating changed: saves and skills follow (changeAbilitiesOrRating), and so does the
 * XP, unless a number of the DM's own stands there.
 */
export function withRating(statBlock: NpcStatBlock, cr: string | undefined): NpcStatBlock {
  const changed = changeAbilitiesOrRating(statBlock, { challengeRating: cr });
  const follows = statBlock.xp === undefined || statBlock.xp === xpForCr(statBlock.challengeRating);
  return follows ? { ...changed, xp: xpForCr(cr) } : changed;
}

/** 10 + the Perception bonus: the skill's where the block lists it, else Wisdom's. */
export const passivePerceptionOf = (statBlock: NpcStatBlock): number =>
  10 + (typeof statBlock.skills?.perception === 'number' ? statBlock.skills.perception : abilityModifier(statBlock.abilities?.wis ?? 10));
