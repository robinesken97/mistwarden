/**
 * The feature building blocks of rules/fifthEdition.ts: level formulas at
 * every level from 1 to 20, pools, granted dice, reroll rules and damage
 * riders, with the SRD features' own numbers (SRD 5.1 class tables).
 */

import {
  addGrantedDie,
  extraD20Expression,
  grantDieSides,
  levelFormulaValue,
  poolAfterRest,
  poolMaximum,
  poolRemaining,
  readDamageRider,
  readFeatureGrant,
  readFeaturePool,
  readGrantedDice,
  readLevelFormula,
  readRerollRule,
  rechargesOn,
  rerollLogText,
  rerollReason,
  rerollsFor,
  restoreToPool,
  riderDamage,
  setPoolRemaining,
  sheetClassLevel,
  spendFromPool,
  spendGrantedDie,
  srdFeatureBlocks,
  withGrantedDie,
  type DamageRider,
  type FeaturePool,
  type GrantedDie,
  type LevelFormula,
} from '../fifthEdition';
import { rollDice } from '../../dice-parser';

const LEVELS = Array.from({ length: 20 }, (_, i) => i + 1);
const as = (className: string, level: number) => ({ classes: [{ name: className, level }] });
const srd = (name: string) => srdFeatureBlocks(name)!;
const formulaOf = (value: number | LevelFormula | { ability: string } | undefined): LevelFormula => {
  if (value === undefined || typeof value === 'number' || !('class' in value)) throw new Error('not a formula');
  return value;
};

describe('a level formula, at every level from 1 to 20', () => {
  it('Lay on Hands: five times the paladin level', () => {
    const formula = formulaOf(srd('Lay on Hands').pool!.max);
    expect(LEVELS.map((l) => levelFormulaValue(formula, as('Paladin', l)))).toEqual(LEVELS.map((l) => 5 * l));
  });

  it.each(['Ki', 'Sorcery Points'])('%s: none at 1st level, then the class level', (name) => {
    const formula = formulaOf(srd(name).pool!.max);
    const className = name === 'Ki' ? 'Monk' : 'Sorcerer';
    expect(LEVELS.map((l) => levelFormulaValue(formula, as(className, l)))).toEqual(LEVELS.map((l) => (l < 2 ? 0 : l)));
  });

  it('Sneak Attack: 1d6 at 1st level and one more every odd level, 10d6 at 19th and 20th', () => {
    const formula = formulaOf(srd('Sneak Attack').rider!.dice!.count);
    expect(LEVELS.map((l) => levelFormulaValue(formula, as('Rogue', l)))).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10]);
  });

  it('Bardic Inspiration: d6, d8 from 5th, d10 from 10th, d12 from 15th', () => {
    const grant = srd('Bardic Inspiration').grant!;
    expect(LEVELS.map((l) => grantDieSides(grant, as('Bard', l)))).toEqual([6, 6, 6, 6, 8, 8, 8, 8, 8, 10, 10, 10, 10, 10, 12, 12, 12, 12, 12, 12]);
  });

  it('Rage damage: +2, +3 from 9th, +4 from 16th', () => {
    const formula = formulaOf(srd('Rage').rider!.bonus);
    expect(LEVELS.map((l) => levelFormulaValue(formula, as('Barbarian', l)))).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4]);
  });

  it('reads the levels of the class named, case aside, from the classes or the class line, and none of another class', () => {
    expect(sheetClassLevel({ classes: [{ name: 'Rogue', level: 5 }, { name: 'Fighter', level: 3 }] }, 'rogue')).toBe(5);
    expect(sheetClassLevel({ class: 'Fighter 3 / Rogue 2' }, 'ROGUE')).toBe(2);
    expect(sheetClassLevel({ class: 'Rogue', level: 7 }, 'Rogue')).toBe(7);
    const sneak = formulaOf(srd('Sneak Attack').rider!.dice!.count);
    expect(levelFormulaValue(sneak, as('Fighter', 9))).toBe(0);
    expect(levelFormulaValue(sneak, { classes: [{ name: 'Rogue', level: 5 }, { name: 'Fighter', level: 3 }] })).toBe(3);
  });

  it('adds `plus`, holds a result at 0, and reads levels past 20 as 20', () => {
    expect(levelFormulaValue({ class: 'Monk', plus: 2 }, as('Monk', 3))).toBe(5);
    expect(levelFormulaValue({ class: 'Monk', plus: -5 }, as('Monk', 3))).toBe(0);
    expect(levelFormulaValue({ class: 'Paladin', times: 5 }, as('Paladin', 25))).toBe(100);
  });

  it('keeps every field of a stored formula, so a save writes back what it read; steps decide the value', () => {
    const both = { class: 'Bard', times: 5, plus: 1, fromLevel: 2, divideUp: 2, steps: [{ level: 1, value: 6 }] };
    expect(readLevelFormula(both)).toEqual(both);
    expect(levelFormulaValue(both, as('Bard', 9))).toBe(6);
  });

  it('reads a stored formula, and refuses one without a class, with numbers out of range or steps out of order', () => {
    expect(readLevelFormula({ class: ' Paladin ', times: 5 })).toEqual({ class: 'Paladin', times: 5 });
    expect(readLevelFormula({ class: 'Bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }] })).toEqual({ class: 'Bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }] });
    for (const raw of [{}, { class: '' }, { class: 'Monk', times: 0 }, { class: 'Monk', times: 1.5 }, { class: 'Monk', fromLevel: 21 },
      { class: 'Bard', steps: [] }, { class: 'Bard', steps: [{ level: 5, value: 8 }, { level: 5, value: 10 }] }, { class: 'Bard', steps: [[1, 6]] }, 'Paladin', null]) {
      expect(readLevelFormula(raw)).toBeUndefined();
    }
  });
});

describe('a pool', () => {
  const layOnHands: FeaturePool = { max: { class: 'Paladin', times: 5 }, used: 0, recharge: 'long' };
  const paladin3 = as('Paladin', 3);

  it('holds its formula\'s maximum, or a number typed by hand in its place', () => {
    expect(poolMaximum(layOnHands, paladin3)).toBe(15);
    expect(poolMaximum({ ...layOnHands, max: 12 }, paladin3)).toBe(12);
  });

  it('spends any amount, and more than is left with a warning that keeps the spend', () => {
    const spent = spendFromPool(layOnHands, 7, paladin3);
    expect(spent).toEqual({ pool: { ...layOnHands, used: 7 } });
    expect(poolRemaining(spent.pool, paladin3)).toBe(8);
    const over = spendFromPool(spent.pool, 10, paladin3);
    expect(over.pool.used).toBe(17);
    expect(over.warning).toBe('Spent 10, but only 8 were left');
    expect(poolRemaining(over.pool, paladin3)).toBe(0);
  });

  it('gives back an amount, never below none spent', () => {
    expect(restoreToPool({ ...layOnHands, used: 9 }, 4).pool.used).toBe(5);
    expect(restoreToPool({ ...layOnHands, used: 3 }, 10).pool.used).toBe(0);
  });

  it('takes what is left typed by hand, over the maximum with a warning', () => {
    expect(setPoolRemaining(layOnHands, 6, paladin3)).toEqual({ pool: { ...layOnHands, used: 9 } });
    const over = setPoolRemaining(layOnHands, 20, paladin3);
    expect(over.pool.used).toBe(0);
    expect(over.warning).toBe('20 is more than the maximum of 15');
  });

  it('comes back whole on its rest and on no other', () => {
    const ki: FeaturePool = { max: { class: 'Monk', fromLevel: 2 }, used: 4, recharge: 'short' };
    expect(poolAfterRest(ki, 'short').used).toBe(0);
    expect(poolAfterRest({ ...layOnHands, used: 4 }, 'short').used).toBe(4);
    expect(poolAfterRest({ ...layOnHands, used: 4 }, 'long').used).toBe(0);
    expect(poolAfterRest({ ...layOnHands, used: 4, recharge: 'none' }, 'long').used).toBe(4);
    expect(rechargesOn('dawn', 'long')).toBe(true);
    expect(rechargesOn('dawn', 'short')).toBe(false);
  });

  it('reads as stored: spent held to 0–999, an unknown recharge as none, an unreadable maximum as no pool', () => {
    expect(readFeaturePool({ max: 10, used: -3, recharge: 'weekly' })).toEqual({ max: 10, used: 0, recharge: 'none' });
    expect(readFeaturePool({ max: { class: 'Monk' }, used: 5000, recharge: 'short' })).toEqual({ max: { class: 'Monk' }, used: 999, recharge: 'short' });
    for (const raw of [{ max: 1000 }, { max: -1 }, { max: 'ten' }, {}, null]) expect(readFeaturePool(raw)).toBeUndefined();
  });
});

describe('a granted die', () => {
  const inspiration: GrantedDie = { die: 8, from: 'Lia', featureName: 'Bardic Inspiration' };

  it('reads a typed die of 4 to 12 sides, or a formula; and none from a formula below its first level', () => {
    expect(readFeatureGrant({ die: 6 })).toEqual({ die: 6 });
    expect(readFeatureGrant({ die: 7 })).toBeUndefined();
    expect(readFeatureGrant({ die: 20 })).toBeUndefined();
    expect(grantDieSides({ die: { class: 'Bard', steps: [{ level: 1, value: 6 }] } }, as('Fighter', 5))).toBeUndefined();
  });

  it('is added to a sheet\'s dice; a second from the same feature and giver with a warning; refused past ten', () => {
    const luck: GrantedDie = { ...inspiration, featureName: 'Shared Luck' };
    expect(addGrantedDie([], luck)).toEqual({ dice: [luck] });
    expect(addGrantedDie([luck], luck)).toEqual({ dice: [luck, luck], warning: 'Already holds a Shared Luck die from Lia' });
    expect(addGrantedDie(Array(10).fill(luck), luck)).toEqual({ problem: 'A sheet holds at most 10 granted dice' });
  });

  it('of Bardic Inspiration is held one at a time, whoever gave it, beside any other feature\'s', () => {
    const luck: GrantedDie = { ...inspiration, featureName: 'Shared Luck' };
    expect(addGrantedDie([luck], inspiration)).toEqual({ dice: [luck, inspiration] });
    expect(addGrantedDie([luck, { ...inspiration, from: 'Someone', die: 6 }], inspiration)).toEqual({ problem: 'This character already holds a Bardic Inspiration die, and may hold only one at a time.' });
  });

  it('is spent only where the sheet still holds that very die: a forged size, giver or index is refused', () => {
    const held = [{ ...inspiration, die: 6 }, inspiration];
    expect(spendGrantedDie(held, 1, inspiration)).toEqual({ dice: [{ ...inspiration, die: 6 }], spent: inspiration });
    expect(spendGrantedDie(held, 0, inspiration)).toEqual({ problem: 'The sheet holds no d8 Bardic Inspiration die from Lia there' });
    expect('problem' in spendGrantedDie(held, 1, { ...inspiration, from: 'Someone' })).toBe(true);
    expect('problem' in spendGrantedDie(held, 1, { ...inspiration, die: 12 })).toBe(true);
    expect('problem' in spendGrantedDie(held, 2, inspiration)).toBe(true);
  });

  it('reads only well-formed dice off a sheet, and adds to an expression', () => {
    expect(readGrantedDice({ grantedDice: [inspiration, { die: 3, from: 'X', featureName: 'Y' }, { die: 6, from: '', featureName: 'Y' }, 'd6'] })).toEqual([inspiration]);
    expect(readGrantedDice({})).toEqual([]);
    expect(withGrantedDie(' 1d20+5 ', 8)).toBe('1d20+5+1d8');
  });
});

describe('reroll rules', () => {
  const lucky = { name: 'Lucky', reroll: srd('Lucky').reroll! };
  const gwf = { name: 'Great Weapon Fighting', reroll: srd('Fighting Style: Great Weapon Fighting').reroll! };
  const extra = { name: 'Second Chance', reroll: { type: 'extraD20' as const, on: ['attack' as const] } };

  it('apply by the roll\'s kind: the d20 of an attack, check or save; the dice of a weapon\'s damage', () => {
    expect(rerollsFor([lucky, gwf, extra], 'attack')).toEqual([{ sides: 20, atMost: 1, reason: 'Lucky' }]);
    expect(rerollsFor([lucky, gwf], 'save')).toEqual([{ sides: 20, atMost: 1, reason: 'Lucky' }]);
    expect(rerollsFor([lucky, gwf], 'damage', true)).toEqual([{ sides: 'any', atMost: 2, reason: 'Great Weapon Fighting' }]);
    expect(rerollsFor([lucky, gwf], 'damage', false)).toEqual([]);
    // An initiative roll is a Dexterity check (SRD 5.1).
    expect(rerollsFor([lucky, gwf, extra], 'initiative')).toEqual([{ sides: 20, atMost: 1, reason: 'Lucky' }]);
    expect(rerollsFor([lucky], null)).toEqual([]);
  });

  it('name the die they roll again: a natural 1 on a d20, a 1 or 2 on any damage die', () => {
    const d20 = rerollsFor([lucky], 'check');
    expect(rerollReason(d20, 20, 1)).toBe('Lucky');
    expect(rerollReason(d20, 20, 2)).toBeNull();
    expect(rerollReason(d20, 6, 1)).toBeNull();
    const damage = rerollsFor([gwf], 'damage', true);
    expect([1, 2, 3].map((v) => rerollReason(damage, 12, v))).toEqual(['Great Weapon Fighting', 'Great Weapon Fighting', null]);
  });

  it('roll a die again once in the parser, the new roll standing however low, and list it', () => {
    // Every die shows 1 (random 0): rolled again once, the second 1 stands.
    const result = rollDice('2d6+3', () => 0, (_sides, value) => (value <= 2 ? 'Great Weapon Fighting' : null));
    expect(result.rolls[0].results).toEqual([1, 1]);
    expect(result.rolls[0].rerolls).toEqual([
      { index: 0, from: 1, to: 1, reason: 'Great Weapon Fighting' },
      { index: 1, from: 1, to: 1, reason: 'Great Weapon Fighting' },
    ]);
    expect(result.total).toBe(5);
    const values = [0, 0.5, 0.95];
    const lifted = rollDice('1d20+5', () => values.shift()!, (sides, value) => (sides === 20 && value === 1 ? 'Lucky' : null));
    expect(lifted.rolls[0].results).toEqual([11]);
    expect(lifted.total).toBe(16);
    expect(rerollLogText(lifted.rolls[0].rerolls!)).toBe('Lucky: 1 → 11');
    expect(rollDice('1d20', () => 0.5).rolls[0]).not.toHaveProperty('rerolls');
  });

  it('read as stored: a reroll needs atMost, an extra d20 is for d20 rolls only', () => {
    expect(readRerollRule({ type: 'reroll', on: ['damage', 'nonsense'], atMost: 2, weaponOnly: true })).toEqual({ type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true });
    expect(readRerollRule({ type: 'extraD20', on: ['attack', 'save'] })).toEqual({ type: 'extraD20', on: ['attack', 'save'] });
    expect(readRerollRule({ type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: false })).toEqual({ type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: false });
    for (const raw of [{ type: 'reroll', on: ['attack'] }, { type: 'reroll', on: ['attack'], atMost: 20 }, { type: 'extraD20', on: ['damage'] }, { type: 'reroll', on: [], atMost: 1 }, { type: 'other', on: ['attack'] }]) {
      expect(readRerollRule(raw)).toBeUndefined();
    }
  });

  it('roll an extra d20 with the roll\'s modifiers, from a plain, advantage or disadvantage d20 test', () => {
    expect(extraD20Expression('1d20+5')).toBe('1d20+5');
    expect(extraD20Expression('2d20kh1+3+1d4')).toBe('1d20+3+1d4');
    expect(extraD20Expression('2d20kl1-1')).toBe('1d20-1');
    expect(extraD20Expression('1d8+1d20')).toBeNull();
    expect(extraD20Expression('1d200')).toBeNull();
  });
});

describe('a damage rider', () => {
  const smite = srd('Divine Smite').rider!;
  const sneak = srd('Sneak Attack (3d6)').rider!;
  const rage = srd('Rage').rider!;
  const added = (name: string, rider: DamageRider, data: unknown, options?: { slotLevel?: number; targetType?: string }) => {
    const r = riderDamage(name, rider, data, options);
    if ('problem' in r) throw new Error(r.problem);
    return r;
  };

  it('Divine Smite: 2d8 with a 1st-level slot, 1d8 more per level above, at most 5d8', () => {
    const paladin = as('Paladin', 17);
    expect([1, 2, 3, 4, 5, 6, 9].map((slot) => added('Divine Smite', smite, paladin, { slotLevel: slot }).expression)).toEqual(['+2d8', '+3d8', '+4d8', '+5d8', '+5d8', '+5d8', '+5d8']);
    expect(added('Divine Smite', smite, paladin, { slotLevel: 2 })).toEqual({ expression: '+3d8', dice: 3, sides: 8, bonus: 0, slotLevel: 2, type: 'radiant', label: 'Divine Smite (2nd-level slot)' });
  });

  it('Divine Smite: 1d8 more against an undead or a fiend, past the 5d8 the slot gives; nothing more against others', () => {
    const paladin = as('Paladin', 9);
    expect(added('Divine Smite', smite, paladin, { slotLevel: 1, targetType: 'Undead' }).expression).toBe('+3d8');
    expect(added('Divine Smite', smite, paladin, { slotLevel: 4, targetType: 'fiend' })).toMatchObject({ expression: '+6d8', label: 'Divine Smite (4th-level slot, vs fiend)' });
    expect(added('Divine Smite', smite, paladin, { slotLevel: 1, targetType: 'beast' }).expression).toBe('+2d8');
  });

  it('Divine Smite: reads the type word of an imported stat block, and takes the switch over it', () => {
    const paladin = as('Paladin', 9);
    const smitten = (options: { targetType?: string; versus?: boolean }) => added('Divine Smite', smite, paladin, { slotLevel: 1, ...options });
    expect(smitten({ targetType: 'Medium undead' }).label).toBe('Divine Smite (1st-level slot, vs undead)');
    expect(smitten({ targetType: 'Medium fiend (devil)' }).label).toBe('Divine Smite (1st-level slot, vs fiend)');
    expect(smitten({ targetType: 'Large fiends' }).expression).toBe('+3d8');
    expect(smitten({ targetType: 'Medium humanoid (any race)' }).expression).toBe('+2d8');
    expect(smitten({ versus: true })).toMatchObject({ expression: '+3d8', label: 'Divine Smite (1st-level slot, vs undead or fiend)' });
    expect(smitten({ targetType: 'undead', versus: false }).expression).toBe('+2d8');
  });

  it('Divine Smite: refused without a slot level, or with one below its lowest', () => {
    expect(riderDamage('Divine Smite', smite, {}, {})).toEqual({ problem: 'Divine Smite spends a spell slot: pick its level' });
    expect(riderDamage('Divine Smite', { ...smite, slot: { fromLevel: 2, perLevel: 1, maxDice: 5 } }, {}, { slotLevel: 1 })).toEqual({ problem: 'Divine Smite needs a slot of 2nd level or higher' });
  });

  it('Sneak Attack: ceil(rogue level / 2) d6, once a turn', () => {
    expect(LEVELS.map((l) => added('Sneak Attack', sneak, as('Rogue', l)).expression)).toEqual(LEVELS.map((l) => `+${Math.ceil(l / 2)}d6`));
    expect(sneak.oncePer).toBe('turn');
    expect(riderDamage('Sneak Attack', sneak, as('Wizard', 5))).toEqual({ problem: 'Sneak Attack adds nothing at this level' });
  });

  it('Rage: a flat +2, +3 from 9th level, +4 from 16th', () => {
    expect([1, 8, 9, 15, 16, 20].map((l) => added('Rage', rage, as('Barbarian', l)))).toEqual([2, 2, 3, 3, 4, 4].map((n) => ({ expression: `+${n}`, dice: 0, sides: null, bonus: n, label: 'Rage' })));
  });

  it('adds dice and a bonus together where a rider has both', () => {
    expect(added('Mixed', { dice: { count: 1, sides: 4 }, bonus: 2 }, {}).expression).toBe('+1d4+2');
  });

  it('reads as stored, and refuses a rider that adds nothing, a die of another size, or a slot without dice', () => {
    expect(readDamageRider(smite)).toEqual(smite);
    expect(readDamageRider({ dice: { count: 2, sides: 8 }, versus: { types: ['undead', 'dragonkin'], dice: 1 }, oncePer: 'round' })).toEqual({ dice: { count: 2, sides: 8 }, versus: { types: ['undead'], dice: 1 } });
    for (const raw of [{}, { dice: { count: 2, sides: 7 } }, { bonus: 0 }, { bonus: 2, slot: { fromLevel: 1, perLevel: 1, maxDice: 5 } }, { dice: { count: 0, sides: 6 } }]) {
      expect(readDamageRider(raw)).toBeUndefined();
    }
  });
});

describe('the SRD features\' blocks', () => {
  it('are offered by the feature\'s name, with its parenthesis or fighting style prefix, as a fresh copy', () => {
    expect(srdFeatureBlocks('Sneak Attack (2d6)')?.rider?.oncePer).toBe('turn');
    expect(srdFeatureBlocks('Fighting Style: Great Weapon Fighting')?.reroll?.atMost).toBe(2);
    expect(srdFeatureBlocks('lay on hands')?.pool?.recharge).toBe('long');
    expect(srdFeatureBlocks('Second Wind')).toBeUndefined();
    srdFeatureBlocks('Ki')!.pool!.used = 5;
    expect(srdFeatureBlocks('Ki')!.pool!.used).toBe(0);
  });

  it('each read back as stored, unchanged', () => {
    for (const name of ['Lay on Hands', 'Ki', 'Sorcery Points', 'Bardic Inspiration', 'Lucky', 'Great Weapon Fighting', 'Sneak Attack', 'Divine Smite', 'Rage']) {
      const blocks = srd(name);
      if (blocks.pool) expect(readFeaturePool(blocks.pool)).toEqual(blocks.pool);
      if (blocks.grant) expect(readFeatureGrant(blocks.grant)).toEqual(blocks.grant);
      if (blocks.reroll) expect(readRerollRule(blocks.reroll)).toEqual(blocks.reroll);
      if (blocks.rider) expect(readDamageRider(blocks.rider)).toEqual(blocks.rider);
    }
  });
});
