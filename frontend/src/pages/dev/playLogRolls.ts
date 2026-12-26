// Added for Mistwarden on 2026-12-15.
// The sample rolls of the play page's roll log (LogDev ?five and ?types): invented or SRD 5.1 names.
import type { DiceRolledEvent } from '@/types';
import { rollDice as rollExpression } from '@/utils/dice-parser';
import { withDamageParts } from '@/utils/rules/effects/damageParts';
import type { DamageType } from '@/utils/rules/effects/model';

const ME = { id: 'u-me', displayName: 'Mara' };
const ILSE = { id: 'u-ilse', displayName: 'Ilse' };
const ODO = { id: 'u-odo', displayName: 'Odo' };
const DM = { id: 'u-dm', displayName: 'Dungeon Master' };

type Die = { sides: number; results: number[]; kept?: number[]; notation?: string };

/** One sample roll, `ago` minutes back; the breakdown is built as the server's is. */
function sample(id: string, who: typeof ME, ago: number, expression: string, dice: Die[], mod: number | null, result: number, extra: Partial<DiceRolledEvent> = {}): DiceRolledEvent {
  return {
    id, userId: who.id, userName: who.displayName, characterName: null, expression, result, purpose: null,
    timestamp: new Date(Date.now() - ago * 60_000).toISOString(),
    breakdown: {
      expression, total: result, formula: '',
      rolls: [
        ...dice.map((d) => ({ type: 'dice' as const, notation: d.notation ?? `${d.results.length}d${d.sides}`, sides: d.sides, count: d.results.length, results: d.results, ...(d.kept ? { kept: d.kept } : {}) })),
        ...(mod === null ? [] : [{ type: 'modifier' as const, value: mod }]),
      ],
    },
    ...extra,
  };
}

/** A damage roll as the table stores it: rolled by the real parser with the dice shown (one list of results per dice term, in order), with its typed parts. */
function typed(id: string, who: typeof ME, ago: number, parts: Array<[string, DamageType | null]>, shown: number[][], extra: Partial<DiceRolledEvent>): DiceRolledEvent {
  const expression = parts.map(([e]) => e).join('+');
  const sides = [...expression.matchAll(/\d*d(\d+)/g)].map((m) => Number(m[1]));
  const queue = shown.flatMap((results, j) => results.map((value) => [value, sides[j]]));
  let at = 0;
  const breakdown = withDamageParts(rollExpression(expression, () => { const [value, faces] = queue[at++]; return (value - 0.5) / faces; }), parts.map(([e, type]) => ({ expression: e, type })));
  return {
    id, userId: who.id, userName: who.displayName, characterName: null, expression, result: breakdown.total, purpose: null,
    timestamp: new Date(Date.now() - ago * 60_000).toISOString(), breakdown, ...extra,
  } as DiceRolledEvent;
}

const LONG_NAME = 'Lord Alistair Bartholomew Featherstonehaugh-Cholmondeley the Third';

/** Oldest first. */
const ROLLS: DiceRolledEvent[] = [
  sample('r1', ODO, 41, '1d20+3', [{ sides: 20, results: [17] }], 3, 20, { characterName: 'Odo', kind: 'check', label: 'Perception', purpose: 'Perception Check' }),
  sample('r2', ILSE, 33, '2d20kh1+5', [{ sides: 20, results: [14, 9], kept: [14], notation: '2d20kh1' }], 5, 19, { characterName: 'Ilse', kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack (Advantage)' }),
  sample('r3', ILSE, 33, '1d8+3', [{ sides: 8, results: [5] }], 3, 8, { characterName: 'Ilse', kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing)' }),
  sample('r4', ODO, 27, '1d20+4', [{ sides: 20, results: [6] }], 4, 10, { characterName: LONG_NAME, kind: 'attack', label: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms', purpose: 'Sword of Unreasonably Long Names and Other Dubious Heirlooms Attack' }),
  sample('r5', DM, 22, '1d20+6', [{ sides: 20, results: [11] }], 6, 17, { characterName: 'Bandit Captain', kind: 'save', label: 'Wisdom', purpose: 'Wisdom Save', secret: true }),
  sample('r6', ME, 15, '1d20+7', [{ sides: 20, results: [20] }], 7, 27, { characterName: 'Brann', kind: 'attack', label: 'Longbow', purpose: 'Longbow Attack' }),
  typed('r7', ME, 15, [['2d8+4', 'piercing'], ['1d6', 'radiant']], [[6, 7], [3]], { characterName: 'Brann', kind: 'damage', label: "Longbow (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)", purpose: "Longbow Damage (piercing, radiant, Hunter's Mark +1d6, Divine Favor +1d4)" }),
  sample('r8', ME, 9, '1d20+2', [{ sides: 20, results: [1] }], 2, 3, { characterName: 'Brann', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save (Disadvantage: Poisoned)' }),
  sample('r9', ME, 6, '4d6kh3', [{ sides: 6, results: [4, 2, 6, 5], kept: [4, 6, 5], notation: '4d6kh3' }], null, 15),
  sample('r10', ILSE, 4, '2d8+3+4', [{ sides: 8, results: [5, 6] }], 7, 18, { characterName: 'Ilse', kind: 'heal', label: 'Cure Wounds (2nd level, WIS +3, Disciple of Life +4)', purpose: 'Cure Wounds Healing (2nd level, WIS +3, Disciple of Life +4)' }),
  sample('r11', ME, 3, '1d20+3', [{ sides: 20, results: [12] }], 3, 15, { characterName: 'Brann', kind: 'initiative', label: 'Brann', purpose: 'Brann Initiative' }),
  sample('r12', ME, 1, '1d20+0', [], 0, 0, { characterName: 'Brann', kind: 'save', label: 'Strength', purpose: 'Strength Save (Automatic failure: Paralyzed)' }),
  sample('r13', ME, 0.1, '2d20kl1+5', [{ sides: 20, results: [15, 8], kept: [8], notation: '2d20kl1' }], 5, 13, { characterName: 'Brann', kind: 'check', label: 'Stealth', purpose: 'Stealth Check (Disadvantage: Armor)' }),
];
/** A damage roll for every shape of the right column. Oldest first. */
const TYPES: DiceRolledEvent[] = [
  sample('t0', ME, 12, '1d8+3', [{ sides: 8, results: [5] }], 3, 8, { characterName: 'Brann', kind: 'damage', label: 'Longsword (slashing)', purpose: 'Longsword Damage (slashing)' }),
  typed('t1', ME, 10, [['1d8+3', 'slashing'], ['2d6', 'fire'], ['1d4', 'radiant']], [[5], [4, 3], [2]], { characterName: 'Brann', kind: 'damage', label: "Longsword (slashing, fire, radiant, Divine Favor +1d4)", purpose: "Longsword Damage (slashing, fire, radiant, Divine Favor +1d4)" }),
  typed('t2', ILSE, 8, [['4d6', 'fire'], ['4d6', 'radiant']], [[6, 2, 5, 3], [4, 4, 1, 6]], { characterName: 'Ilse', kind: 'damage', label: 'Flame Strike (fire, radiant)', purpose: 'Flame Strike Damage (fire, radiant)' }),
  typed('t3', ME, 6, [['8d6', 'fire']], [[4, 6, 3, 5, 2, 6, 1, 2]], { characterName: 'Brann', kind: 'damage', label: 'Fireball (fire)', purpose: 'Fireball Damage (fire)' }),
  sample('t4', ILSE, 4, '2d6+3', [{ sides: 6, results: [4, 3] }], 3, 10, { characterName: 'Ilse', kind: 'damage', label: 'Hand of Mystery', purpose: 'Hand of Mystery Damage' }),
  typed('t5', ODO, 2, [['3d6', 'cold'], ['3d6', 'lightning'], ['2d6', 'thunder'], ['2d6', 'psychic']], [[3, 4, 5], [2, 3, 4], [4, 2], [1, 3]], { characterName: 'Odo', kind: 'damage', label: 'Prismatic Burst (cold, lightning, thunder, psychic)', purpose: 'Prismatic Burst Damage (cold, lightning, thunder, psychic)' }),
  // A critical hit (doubled dice) with a rider, a part of no known type, and a roll the old way (no parts, one type in its purpose: t0).
  typed('t7', ME, 1.5, [['4d8+4', 'piercing'], ['2d4', 'radiant']], [[7, 2, 5, 3], [3, 4]], { characterName: 'Brann', kind: 'damage', label: 'Longbow (piercing, radiant, Divine Favor +1d4)', purpose: 'Longbow Damage (piercing, radiant, Divine Favor +1d4)' }),
  typed('t8', ILSE, 1, [['1d8+2', null], ['1d4', 'radiant']], [[6], [2]], { characterName: 'Ilse', kind: 'damage', label: 'Mace of Mystery (radiant)', purpose: 'Mace of Mystery Damage (radiant)' }),
  sample('t6', ILSE, 1, '2d8+3', [{ sides: 8, results: [5, 6] }], 3, 14, { characterName: 'Ilse', kind: 'heal', label: 'Cure Wounds (2nd level, WIS +3)', purpose: 'Cure Wounds Healing (2nd level, WIS +3)' }),
];

/** LogDev ?types: an advantage attack, then the right column's every shape, a heal last. */
export const LOG_TYPES: DiceRolledEvent[] = [ROLLS[1], ...TYPES];

/** LogDev ?five: an attack with advantage, its damage, a save, a check with disadvantage, a heal. */
export const FIVE_ROLLS: DiceRolledEvent[] = [ROLLS[1], ROLLS[2], ROLLS[7], ROLLS[9], ROLLS[12]];
