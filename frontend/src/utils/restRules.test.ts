// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { setFeatureUsed, takeRest, type RestTable } from './featureUses';
import { readFeatureUses } from './featureEntries';
import { treatForHitDie, fightHitDie, hitDiceTotal, NO_KIT } from './rules/hitDiceRules';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

type Sheet = FifthEditionCharacterData;
const sheet = (extra: Record<string, unknown>) => extra as unknown as Sheet;
const rest = (s: Sheet, kind: 'short' | 'long', rollDie: (sides: number) => number = () => 1, table?: RestTable) => takeRest(s, kind, undefined, undefined, undefined, rollDie, table);
const usesOf = (s: Sheet) => readFeatureUses((s.featuresAndTraits as Array<{ uses: unknown }>)[0].uses)!;
const feature = (uses: Record<string, unknown>) => sheet({ featuresAndTraits: [{ name: 'Gift', description: '', uses: { max: 3, used: 1, recharge: 'long', ...uses } }] });

describe('uses that come back only once all are spent', () => {
  it('stay spent until the last one is, then come back whole', () => {
    expect(usesOf(rest(feature({ refill: 'empty' }), 'long').sheet).used).toBe(1);
    const back = rest(feature({ refill: 'empty', used: 3 }), 'long');
    expect(usesOf(back.sheet)).toEqual({ max: 3, used: 0, recharge: 'long', refill: 'empty' });
    expect(back.changes).toContain('Uses back: Gift (3)');
  });
});

describe('uses that come back after 1d4 rests', () => {
  it('roll the wait at the first rest and count it down', () => {
    const first = rest(feature({ refill: 'afterRests' }), 'long', () => 3);
    expect(usesOf(first.sheet)).toMatchObject({ used: 1, restsLeft: 2 });
    expect(first.rolls).toEqual(['Gift: back after 2 more rests']);
    const second = rest(first.sheet, 'long', () => 4);
    expect(usesOf(second.sheet)).toMatchObject({ used: 1, restsLeft: 1 });
    const third = rest(second.sheet, 'long', () => 4);
    expect(usesOf(third.sheet)).toEqual({ max: 3, used: 0, recharge: 'long', refill: 'afterRests' });
  });

  it('come back at once on a 1, and a short rest does not count for a long one', () => {
    expect(usesOf(rest(feature({ refill: 'afterRests' }), 'long', () => 1).sheet).used).toBe(0);
    expect(usesOf(rest(feature({ refill: 'afterRests' }), 'short', () => 1).sheet).used).toBe(1);
  });

  it('are only named where the rest is just shown', () => {
    const shown = rest(feature({ refill: 'afterRests' }), 'long', () => { throw new Error('rolled'); }, { preview: true });
    expect(shown.changes).toContain('Gift: 1d4 rests to wait, rolled as you rest');
  });

  it('wait for nothing once given back by hand', () => {
    const given = setFeatureUsed(feature({ refill: 'afterRests', restsLeft: 3 }), 0, 'Gift', 0);
    expect(usesOf(given)).toEqual({ max: 3, used: 0, recharge: 'long', refill: 'afterRests' });
  });
});

describe('item charges that come back by a die roll', () => {
  const wand = () => sheet({ inventory: [{ name: 'Wand', charges: { max: 7, used: 6, recharge: 'dawn', rechargeRoll: '1d6+1' } }] });

  it('are rolled with the rest, never past the charges spent', () => {
    const some = rest(wand(), 'long', () => 2, { rollCharges: true });
    expect(some.sheet.inventory![0].charges).toMatchObject({ used: 3, rechargeRoll: '1d6+1' });
    expect(some.rolls).toEqual(['Wand regains 3 charges (1d6+1: 3)']);
    const all = rest(sheet({ inventory: [{ name: 'Wand', charges: { max: 7, used: 2, recharge: 'dawn', rechargeRoll: '1d6+1' } }] }), 'long', () => 6, { rollCharges: true });
    expect(all.sheet.inventory![0].charges).toMatchObject({ used: 0 });
  });

  it('are left to the hand where the table does not roll them, and on a short rest', () => {
    const by = rest(wand(), 'long');
    expect(by.changes).toContain('Roll for charges regained: Wand (1d6+1)');
    expect(by.sheet.inventory![0].charges).toMatchObject({ used: 6 });
    expect(rest(wand(), 'short', () => 6, { rollCharges: true }).sheet.inventory![0].charges).toMatchObject({ used: 6 });
    expect(rest(wand(), 'long', () => 6, { rollCharges: true, preview: true }).changes).toContain('Charges regained are rolled as you rest: Wand (1d6+1)');
  });
});

describe('Hit Dice under the optional rules', () => {
  const pools = (remaining: number) => sheet({ hitDice: [{ class: 'Fighter', die: 'd10', maximum: 8, remaining }] });

  it('a long rest gives all back and a short rest a quarter where they can be spent in a fight', () => {
    expect(rest(pools(0), 'long', undefined, { hitDiceInFight: true }).sheet.hitDice![0].remaining).toBe(8);
    expect(rest(pools(0), 'short', undefined, { hitDiceInFight: true }).sheet.hitDice![0].remaining).toBe(2);
    expect(rest(pools(0), 'long').sheet.hitDice![0].remaining).toBe(4);
    expect(rest(pools(0), 'short').sheet.hitDice![0].remaining).toBe(0);
  });

  it('any rest ends a treatment and the dice spent with an action', () => {
    const rested = rest(sheet({ hitDiceTreated: true, hitDiceAction: { dice: 2, turn: 'a' } }), 'short').sheet;
    expect(rested.hitDiceTreated).toBeUndefined();
    expect(rested.hitDiceAction).toBeUndefined();
  });

  it('takes one use of a healer\'s kit, once', () => {
    const with_ = { inventory: [{ name: "Healer's Kit", quantity: 1 }] };
    const treated = treatForHitDie(with_, true);
    expect(treated).toMatchObject({ ok: true, sheet: { hitDiceTreated: true } });
    if (!treated.ok) return;
    expect(treatForHitDie(treated.sheet, true)).toEqual({ ok: true, sheet: treated.sheet });
    expect(treatForHitDie({}, true)).toEqual({ ok: false, error: NO_KIT });
    expect(treatForHitDie({}, true, true)).toEqual({ ok: true, sheet: {} });
    expect(treatForHitDie({}, false)).toEqual({ ok: true, sheet: {} });
  });

  it('dice spent with an action take it once, in one turn, up to half of them', () => {
    expect(hitDiceTotal({ hitDice: [{ total: '5d10' }, { maximum: 3 }] })).toBe(8);
    expect(fightHitDie({}, 8, 'a')).toEqual({ first: true, spent: { dice: 1, turn: 'a' } });
    expect(fightHitDie({ hitDiceAction: { dice: 1, turn: 'a' } }, 8, 'a')).toEqual({ first: false, spent: { dice: 2, turn: 'a' } });
    expect(fightHitDie({ hitDiceAction: { dice: 4, turn: 'a' } }, 8, 'a').problem).toMatch(/half/);
    expect(fightHitDie({ hitDiceAction: { dice: 1, turn: 'a' } }, 8, 'b').problem).toMatch(/rest comes first/);
  });
});
