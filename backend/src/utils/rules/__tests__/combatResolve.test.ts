// Added for Mistwarden on 2026-12-18.
/**
 * The rules a combat event is resolved by (utils/rules/combatResolve.ts): an attack against an Armor Class, a save
 * against a DC, the damage after a save for half and the defenses (a stat block's, read by effects/evaluate.ts), and
 * what 0 hit points means. Pure: no database.
 */

import { attackResult, d20Mode, damageForOutcome, defenseLevels, halveParts, partsAfterReactions, reduceParts, withDisadvantage, withExtraD20, withModes, keptD20, saveResult, zeroConsequence, withEffectDice } from '../combatResolve';
import { defendedNpcHit } from '../effects/evaluate';

describe('attackResult', () => {
  it('hits at or above the AC and misses below it', () => {
    expect(attackResult({ total: 15, face: 10 }, 15)).toEqual({ outcome: 'hit', critical: false });
    expect(attackResult({ total: 14, face: 10 }, 15)).toEqual({ outcome: 'miss', critical: false });
  });

  it('a natural 20 hits and is critical whatever the AC; a natural 1 misses whatever the total', () => {
    expect(attackResult({ total: 21, face: 20 }, 30)).toEqual({ outcome: 'hit', critical: true });
    expect(attackResult({ total: 40, face: 1 }, 5)).toEqual({ outcome: 'miss', critical: false });
  });

  it('a lower crit range makes a 19 critical; the client\'s automatic critical needs a hit', () => {
    expect(attackResult({ total: 20, face: 19 }, 25, 19)).toEqual({ outcome: 'hit', critical: true });
    expect(attackResult({ total: 20, face: 19 }, 25, 20)).toEqual({ outcome: 'miss', critical: false });
    expect(attackResult({ total: 16, face: 12 }, 15, 20, true)).toEqual({ outcome: 'hit', critical: true });
    expect(attackResult({ total: 14, face: 12 }, 15, 20, true)).toEqual({ outcome: 'miss', critical: false });
  });

  it('without an AC the outcome is the GM\'s call, unless the d20 decides', () => {
    expect(attackResult({ total: 15, face: 10 }, null).outcome).toBeNull();
    expect(attackResult({ total: 21, face: 20 }, null).outcome).toBe('hit');
  });
});

describe('saveResult', () => {
  it('meets the DC to succeed; a condition decides without a roll; nothing without a DC', () => {
    expect(saveResult(14, 14)).toBe('success');
    expect(saveResult(13, 14)).toBe('fail');
    expect(saveResult(null, 14, 'fail')).toBe('fail');
    expect(saveResult(12, null)).toBeNull();
  });
});

describe('damage after a save and the defenses', () => {
  const fire = [{ amount: 28, type: 'fire' as const }];

  it('a passed save halves (rounded down once over the whole), a failed one takes all, a miss none', () => {
    expect(damageForOutcome(fire, 'success', 'half')).toEqual({ parts: [{ amount: 14, type: 'fire' }], half: true });
    expect(damageForOutcome(fire, 'fail', 'half')).toEqual({ parts: [{ amount: 28, type: 'fire' }], half: false });
    expect(damageForOutcome(fire, 'success', 'none')).toBeNull();
    expect(damageForOutcome(fire, 'miss', 'half')).toBeNull();
    // Evasion: only where a success would halve, and never where the outcome is the GM's call.
    expect(damageForOutcome(fire, 'success', 'half', true)).toBeNull();
    expect(damageForOutcome(fire, 'fail', 'half', true)).toEqual({ parts: [{ amount: 14, type: 'fire' }], half: true });
    expect(damageForOutcome(fire, 'fail', 'none', true)).toEqual({ parts: [{ amount: 28, type: 'fire' }], half: false });
    expect(damageForOutcome(fire, null, 'half', true)).toEqual({ parts: [{ amount: 28, type: 'fire' }], half: false });
    expect(halveParts([{ amount: 5, type: 'fire' }, { amount: 5, type: 'cold' }])).toEqual([{ amount: 3, type: 'fire' }, { amount: 2, type: 'cold' }]);
    expect(halveParts([{ amount: 7, type: 'fire' }]).reduce((s, p) => s + p.amount, 0)).toBe(3);
  });

  it('half first, then resistance: 28 becomes 14 on a save, then 7 resisted', () => {
    const taken = damageForOutcome(fire, 'success', 'half')!;
    const hit = defendedNpcHit({ damageResistances: 'fire' }, undefined, taken.parts, true);
    expect(hit.amount).toBe(7);
    expect(defenseLevels(hit.parts)).toEqual(['resistance']);
  });

  it('a resistance and a vulnerability to one type meet ("both"); immunity takes all', () => {
    const both = defendedNpcHit({ damageResistances: 'fire', damageVulnerabilities: 'fire' }, undefined, [{ amount: 9, type: 'fire' }], true);
    expect(both.amount).toBe(8);
    expect(defenseLevels(both.parts)).toEqual(['both']);
    const immune = defendedNpcHit({ damageImmunities: 'poison' }, undefined, [{ amount: 12, type: 'poison' }, { amount: 4, type: 'piercing' }], true);
    expect(immune.amount).toBe(4);
    expect(defenseLevels(immune.parts)).toEqual(['immunity']);
  });

  it('a vulnerability doubles', () => {
    const hit = defendedNpcHit({ damageVulnerabilities: 'bludgeoning' }, undefined, [{ amount: 6, type: 'bludgeoning' }], true);
    expect(hit.amount).toBe(12);
    expect(defenseLevels(hit.parts)).toEqual(['vulnerability']);
  });
});

describe('zeroConsequence', () => {
  const hp = { current: 10, max: 20, temp: 3 };

  it('a player\'s character goes down at 0; a monster is killed; a knock-out leaves it down', () => {
    expect(zeroConsequence(hp, 13, 'character')).toBe('down');
    expect(zeroConsequence(hp, 13, 'monster')).toBe('killed');
    expect(zeroConsequence(hp, 13, 'monster', true)).toBe('down');
  });

  it('temporary hit points go first; nothing where it stays above 0 or was at 0 already', () => {
    expect(zeroConsequence(hp, 12, 'monster')).toBeNull();
    expect(zeroConsequence({ current: 0, max: 20, temp: 0 }, 5, 'monster')).toBeNull();
    expect(zeroConsequence(null, 50, 'monster')).toBeNull();
  });
});

describe('keptD20', () => {
  it('reads the kept d20 of a roll with advantage, null without a d20', () => {
    expect(keptD20({ rolls: [{ type: 'dice', sides: 20, results: [4, 17], kept: [17] }, { type: 'modifier' }] })).toBe(17);
    expect(keptD20({ rolls: [{ type: 'dice', sides: 6, results: [3], kept: [3] }] })).toBeNull();
  });
});

describe('d20Mode', () => {
  const d20 = (modifier?: 'kh' | 'kl' | 'dl' | 'dh', count = 2, modifierCount = 1) => ({ rolls: [{ type: 'dice', sides: 20, count, modifier, modifierCount }, { type: 'modifier' }] });
  it('names advantage and disadvantage, nothing for a plain or another roll', () => {
    expect(d20Mode(d20('kh'))).toBe('advantage');
    expect(d20Mode(d20('kl'))).toBe('disadvantage');
    expect(d20Mode(d20('dl'))).toBe('advantage');
    expect(d20Mode(d20('dh'))).toBe('disadvantage');
    // Bless: the d20 term is read among the others.
    expect(d20Mode({ rolls: [{ type: 'dice', sides: 20, count: 2, modifier: 'kh', modifierCount: 1 }, { type: 'dice', sides: 4, count: 1 }] })).toBe('advantage');
    expect(d20Mode(d20(undefined, 1, undefined))).toBeNull();
    expect(d20Mode(d20('kh', 4, 2))).toBeNull();
    expect(d20Mode({ rolls: [{ type: 'dice', sides: 6, count: 2, modifier: 'kh', modifierCount: 1 }] })).toBeNull();
    expect(d20Mode(null)).toBeNull();
  });
});

describe('what a reaction changes', () => {
  it('takes 11 off 9 piercing and 6 fire: 0 and 4, and never goes below 0', () => {
    const parts = [{ amount: 9, type: 'piercing' as const }, { amount: 6, type: 'fire' as const }];
    expect(reduceParts(parts, 11).map((p) => p.amount)).toEqual([0, 4]);
    expect(reduceParts(parts, 40).map((p) => p.amount)).toEqual([0, 0]);
  });

  it('puts disadvantage on an attack: a plain d20 gets it, advantage is cancelled, one that had both stays plain', () => {
    expect(withDisadvantage('1d20+5', false)).toBe('2d20kl1+5');
    expect(withDisadvantage('2d20kh1+5', false)).toBe('1d20+5');
    expect(withDisadvantage('2d20kl1+5', false)).toBe('2d20kl1+5');
    expect(withDisadvantage('1d20+5', true)).toBe('1d20+5');
    expect(withDisadvantage('2d20kh1+5', true)).toBe('1d20+5');
    expect(withDisadvantage('1d1+14', false)).toBe('1d1+14');
  });

  it.each([
    ['1d20+5', true, false, '2d20kh1+5'], ['1d20+5', false, true, '2d20kl1+5'], ['2d20kh1+5', true, false, '2d20kh1+5'], ['2d20kl1+5', false, true, '2d20kl1+5'],
    ['1d20+5', true, true, '1d20+5'], ['2d20kh1+5', false, true, '1d20+5'], ['2d20kl1', true, false, '1d20'], ['2d20kh1', true, true, '1d20'],
  ])('counts what it is given once with what stands in %s (advantage %s, disadvantage %s)', (expression, adv, dis, after) => {
    expect(withModes({ expression }, { adv, dis })).toEqual({ expression: after, ...(after.startsWith('1d20') && { settled: true }) });
  });

  it('gives no mode to a settled d20, to a roll without one, or where there is none to give', () => {
    expect(withModes({ expression: '1d20', settled: true as const }, { adv: true, dis: false })).toEqual({ expression: '1d20', settled: true });
    expect(withModes({ expression: '1d1+14' }, { adv: true, dis: false })).toEqual({ expression: '1d1+14' });
    expect(withModes({ expression: '1d20' }, { adv: false, dis: false })).toEqual({ expression: '1d20' });
  });

  it('counts the higher or the lower of an attack\'s d20 and one more: 15 + 5 with a 4 is 9, with an 18 is 23', () => {
    const roll = { total: 20, face: 15 };
    expect(withExtraD20(roll, 4, 'lower')).toEqual({ total: 9, face: 4 });
    expect(withExtraD20(roll, 4, 'higher')).toEqual(roll);
    expect(withExtraD20(roll, 18, 'higher')).toEqual({ total: 23, face: 18 });
    expect(withExtraD20({ total: 12, face: null }, 18, 'higher')).toEqual({ total: 12, face: null });
  });

  it('leaves nothing of the damage of one who takes none', () => {
    const by = { tokenId: 'pc', mapId: 'm', name: 'Aldra' };
    expect(partsAfterReactions([{ amount: 28, type: 'fire' }], [{ name: 'Test Ward', by, damage: 'none' }])).toEqual([{ amount: 0, type: 'fire' }]);
  });

  it('cuts the damage of the types a reaction names alone', () => {
    const by = { tokenId: 'pc', mapId: 'm', name: 'Aldra' };
    const parts = [{ amount: 9, type: 'slashing' as const }, { amount: 10, type: 'fire' as const }];
    expect(partsAfterReactions(parts, [{ name: 'Test Ward', by, damage: 'half', types: ['fire'] }])).toEqual([{ amount: 9, type: 'slashing' }, { amount: 5, type: 'fire' }]);
    expect(partsAfterReactions(parts, [{ name: 'Test Ward', by, damage: 'less', reduced: 30, types: ['fire'] }])).toEqual([{ amount: 9, type: 'slashing' }, { amount: 0, type: 'fire' }]);
  });
});

describe('withEffectDice: the dice effects on the attacker add', () => {
  it.each([
    ['1d20+5', ['1d4'], '1d20+5+1d4'],
    ['2d20kh1 + 5', ['1d4', '-1d4'], '2d20kh1 + 5+1d4-1d4'],
    // The die the client put in itself counts once.
    ['1d20+1d4+5', ['1d4'], '1d20+5+1d4'],
    ['1d20 + D4 + 5', ['1d4'], '1d20 + 5+1d4'],
    ['1d20-1d4+5', ['-1d4'], '1d20+5-1d4'],
    ['1d20+1d4+1d4+5', ['1d4'], '1d20+1d4+5+1d4'],
    // Another die is no copy of it.
    ['1d20-1d4', ['1d4'], '1d20-1d4+1d4'],
    ['1d20+1d40+11d4', ['1d4'], '1d20+1d40+11d4+1d4'],
    ['1d20+1d4', [], '1d20+1d4'],
  ])('%s with %j', (expression, dice, expected) => {
    expect(withEffectDice(expression, dice)).toBe(expected);
  });
});
