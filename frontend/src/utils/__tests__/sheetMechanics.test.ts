// Added for Mistwarden on 2026-12-11.
/** Moves during play on a 5E sheet, and what a rest does to item charges, effects and concentration. */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData, FifthEditionSpellSlots } from '@/types/game-systems/fifthEdition';
import { takeRest } from '../featureUses';
import {
  changeHitPoints, changeHitPointsWithDeathSaves, consumeItem, recordRiderUses, remainingSlots, resetRiderUse, riderTurn, riderUsed, restoreSlots, spellCostKind, spendHitDie, spendHitDieAndHeal, spendSlot, startConcentration, toggleAttune, toggleEquip, spendItemCharge,
} from '../sheetMechanics';

const score = { score: 10, modifier: 0 };
const slots = (over: Partial<Record<string, { total: number; expended: number }>> = {}) => Object.fromEntries(
  ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((l) => [l, over[l] ?? { total: 0, expended: 0 }]),
) as unknown as FifthEditionSpellSlots;

function sheet(over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  return {
    characterName: 'Test', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2,
    stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
    ...over,
  };
}

describe('spell slots', () => {
  const caster = sheet({ spellcasting: { slots: slots({ 1: { total: 4, expended: 3 }, 2: { total: 2, expended: 2 } }) } });

  it('counts what is left of a level, and none of a level the sheet lacks', () => {
    expect(remainingSlots(caster, 1)).toBe(1);
    expect(remainingSlots(caster, 2)).toBe(0);
    expect(remainingSlots(sheet(), 1)).toBe(0);
  });

  it('spends one, and refuses when none is left', () => {
    expect(spendSlot(caster, 1).spellcasting?.slots?.['1']).toEqual({ total: 4, expended: 4 });
    expect(() => spendSlot(caster, 2)).toThrow('No level 2 spell slot left.');
    expect(() => spendSlot(sheet(), 1)).toThrow();
  });

  it('restores one per level listed, never past the maximum', () => {
    const back = restoreSlots(caster, [1, 1, 1, 1, 2]);
    expect(back.spellcasting?.slots?.['1']).toEqual({ total: 4, expended: 0 });
    expect(back.spellcasting?.slots?.['2']).toEqual({ total: 2, expended: 1 });
    expect(restoreSlots(caster, [3])).toBe(caster);
  });
});

describe('concentration', () => {
  it('replaces the spell held, returns it, and ends the effects hanging on it', () => {
    const held = sheet({
      concentration: { spell: 'Bless' },
      activeEffects: [{ id: 'a', name: 'Blessed', until: 'concentration' }, { id: 'b', name: 'Mage Armor', until: 'long' }],
    });
    const { sheet: s, dropped } = startConcentration(held, { spell: 'Haste', duration: '1 minute' });
    expect(dropped).toEqual({ spell: 'Bless' });
    expect(s.concentration).toEqual({ spell: 'Haste', duration: '1 minute' });
    expect(s.activeEffects?.map((e) => e.id)).toEqual(['b']);
    expect(startConcentration(sheet(), { spell: 'Bless' }).dropped).toBeNull();
  });

  it('re-exports the casting cost reader', () => {
    expect(spellCostKind('1 bonus action')).toBe('bonus');
  });
});

describe('items', () => {
  const wand = { name: 'Wand', charges: { max: 7, used: 5, recharge: 'dawn' as const, rechargeRoll: '1d6+1' } };
  const potion = { name: 'Potion of Healing', quantity: 2, consumable: true, useRoll: '2d4+2' };

  it('spends charges, and refuses more than are left or an item without them', () => {
    const s = sheet({ inventory: [wand, potion] });
    expect(spendItemCharge(s, 0, 2).inventory?.[0].charges).toEqual({ ...wand.charges, used: 7 });
    expect(() => spendItemCharge(s, 0, 3)).toThrow('Wand has 2 charge(s) left.');
    expect(() => spendItemCharge(s, 1)).toThrow('has no charges');
    expect(() => spendItemCharge(s, 5)).toThrow('changed meanwhile');
  });

  it('uses one up, and removes the row at none', () => {
    const s = consumeItem(sheet({ inventory: [potion, wand] }), 0);
    expect(s.inventory?.[0].quantity).toBe(1);
    expect(consumeItem(s, 0).inventory?.map((i) => i.name)).toEqual(['Wand']);
    expect(consumeItem(sheet({ inventory: [{ name: 'Torch' }] }), 0).inventory).toEqual([]);
  });

  it('equips and attunes, a fourth item only where the DM or an effect allows it', () => {
    const s = sheet({ inventory: [{ name: 'A', attuned: true }, { name: 'B', attuned: true }, { name: 'C', attuned: true }, { name: 'D' }] });
    expect(toggleEquip(s, 3).inventory?.[3].equipped).toBe(true);
    expect(() => toggleAttune(s, 3)).toThrow('Attuned to 3 items already');
    expect(toggleAttune(s, 3, { overrule: true }).inventory?.filter((i) => i.attuned)).toHaveLength(4);
    const boon = { name: 'Boon', source: { kind: 'manual' as const, name: 'Boon' }, modifiers: [{ kind: 'bonus' as const, target: 'attunementMax' as const, amount: 1 }] };
    expect(toggleAttune(s, 3, { applied: [boon] }).inventory?.filter((i) => i.attuned)).toHaveLength(4);
    const freed = toggleAttune(s, 0);
    expect(freed.inventory?.[0].attuned).toBe(false);
    expect(toggleAttune(freed, 3).inventory?.[3].attuned).toBe(true);
  });
});

describe('takeRest with charges, effects and concentration', () => {
  const tired = sheet({
    inventory: [
      { name: 'Short Ring', charges: { max: 2, used: 2, recharge: 'short' } },
      { name: 'Long Cloak', charges: { max: 3, used: 1, recharge: 'long' } },
      { name: 'Dawn Staff', charges: { max: 5, used: 4, recharge: 'dawn' } },
      { name: 'Wand', charges: { max: 7, used: 5, recharge: 'dawn', rechargeRoll: '1d6+1' } },
      { name: 'Hand Gem', charges: { max: 1, used: 1, recharge: 'none' } },
    ],
    activeEffects: [
      { id: '1', name: 'Short Boon', until: 'short' },
      { id: '2', name: 'Long Ward', until: 'long' },
      { id: '3', name: 'Held', until: 'manual' },
      { id: '4', name: 'Shield of Faith', until: 'concentration', acBonus: 2 },
    ],
    concentration: { spell: 'Shield of Faith' },
  });
  const used = (s: FifthEditionCharacterData) => s.inventory?.map((i) => i.charges?.used);

  it('a short rest brings back short charges and ends short effects only', () => {
    const { sheet: s, changes } = takeRest(tired, 'short');
    expect(used(s)).toEqual([0, 1, 4, 5, 1]);
    expect(s.activeEffects?.map((e) => e.id)).toEqual(['2', '3', '4']);
    expect(s.concentration).toEqual({ spell: 'Shield of Faith' });
    expect(changes).toEqual(['Charges back: Short Ring (2)', 'Effects ended: Short Boon']);
  });

  it('a long rest brings back short, long and dawn charges, names the rolls, and ends concentration', () => {
    const { sheet: s, changes } = takeRest(tired, 'long');
    expect(used(s)).toEqual([0, 0, 0, 5, 1]);
    expect(s.inventory?.[3].charges?.rechargeRoll).toBe('1d6+1');
    expect(s.activeEffects?.map((e) => e.id)).toEqual(['3']);
    expect(s.concentration).toBeNull();
    expect(changes).toEqual([
      'Charges back: Short Ring (2), Long Cloak (1), Dawn Staff (4)',
      'Roll for charges regained: Wand (1d6+1)',
      'Effects ended: Short Boon, Long Ward',
      'Concentration on Shield of Faith ended',
    ]);
  });
});

describe('spending a hit die', () => {
  const pools = sheet({ hitDice: [{ class: 'Wizard', die: 'd6', maximum: 3, remaining: 2 }, { class: 'Fighter', die: 'd10', maximum: 1, remaining: 0 }] });

  it('takes one die from the pool and leaves the others', () => {
    const after = spendHitDie(pools, 0);
    expect(after.hitDice?.map((p) => p.remaining)).toEqual([1, 0]);
    expect(pools.hitDice?.[0].remaining).toBe(2);
  });

  it('refuses an empty pool and a pool that is not there', () => {
    expect(() => spendHitDie(pools, 1)).toThrow('No hit dice remaining');
    expect(() => spendHitDie(pools, 5)).toThrow('No hit dice pool');
  });

  it('heals the roll\'s total off the table, at least 0 and no further than the maximum', () => {
    const hurt = { ...pools, hp: { current: 4, maximum: 10, temporary: 0 } };
    expect(spendHitDieAndHeal(hurt, 0, 5).hp).toEqual({ current: 9, maximum: 10, temporary: 0 });
    expect(spendHitDieAndHeal(hurt, 0, 9).hp?.current).toBe(10);
    expect(spendHitDieAndHeal(hurt, 0, -1).hp?.current).toBe(4);
    expect(spendHitDieAndHeal(hurt, 0, 5).hitDice?.[0].remaining).toBe(1);
    // Hit points above the maximum known here are never lowered.
    expect(spendHitDieAndHeal({ ...hurt, hp: { ...hurt.hp, current: 14 } }, 0, 5).hp?.current).toBe(14);
    expect(() => spendHitDieAndHeal(hurt, 1, 5)).toThrow('No hit dice remaining');
  });
});

describe('healing up to the maximum the effects read (Aid)', () => {
  const aid = { name: 'Aid', source: { kind: 'spell' as const, name: 'Aid' }, modifiers: [{ kind: 'bonus' as const, target: 'hpMax' as const, amount: 5 }] };
  const hurt = () => sheet({ hp: { current: 10, maximum: 20, temporary: 0 } });

  it('stops at the stored maximum plus 5 with Aid on the creature, and the stored maximum stays', () => {
    const healed = changeHitPoints(hurt(), 'heal', 30, false, [aid]);
    expect(healed.hp).toEqual({ current: 25, maximum: 20, temporary: 0 });
    expect(changeHitPointsWithDeathSaves(hurt(), 'heal', 30, {}, false, { type: undefined, applied: [aid] }).sheet.hp?.current).toBe(25);
  });

  it('a heal never lowers the hit points under a stronger casting whose level the player is not sent', () => {
    const running = { ...aid, duration: { rounds: 4800 } };
    const npc = { ...running, modifiers: [{ ...aid.modifiers[0], amount: 20 }] };
    const own = { ...running, spellLevel: 2, outweighed: true as const };
    const full = sheet({ hp: { current: 38, maximum: 20, temporary: 0 } });
    for (const applied of [[npc, own], [own, npc]]) expect(changeHitPoints(full, 'heal', 1, false, applied).hp).toEqual({ current: 39, maximum: 20, temporary: 0 });
  });

  it('stops at the stored maximum without it', () => {
    expect(changeHitPoints(hurt(), 'heal', 30).hp?.current).toBe(20);
  });

  it('a Hit Die spent off the table heals up to the maximum the sheet\'s own effects read', () => {
    const own = sheet({ hp: { current: 10, maximum: 20, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 2, remaining: 2 }], activeEffects: [{ id: 'aid', name: 'Aid', modifiers: aid.modifiers }] });
    expect(spendHitDieAndHeal(own, 0, 30).hp?.current).toBe(25);
  });
});

describe('a feature rider\'s use on a damage roll (riderUses)', () => {
  const caster = sheet({ spellcasting: { slots: slots({ 1: { total: 4, expended: 3 }, 2: { total: 2, expended: 0 } }) } });
  const smite = { id: 'a', name: 'Divine Smite', spend: 1 };

  it('spends the slot once, also when the same use is saved twice', () => {
    const once = recordRiderUses(caster, [smite]);
    expect(remainingSlots(once, 1)).toBe(0);
    expect(once.riderUses).toEqual([{ id: 'a', name: 'Divine Smite' }]);
    expect(recordRiderUses(once, [smite])).toEqual(once);
  });

  it('throws where another use took the last slot, and leaves a slot alone without `spend`', () => {
    expect(() => recordRiderUses(recordRiderUses(caster, [smite]), [{ ...smite, id: 'b' }])).toThrow('No level 1 spell slot left.');
    expect(remainingSlots(recordRiderUses(caster, [{ id: 'c', name: 'Divine Smite' }]), 1)).toBe(1);
  });

  it('keeps a once-per-turn use for its turn only, outside a fight until it is reset', () => {
    const inTurn = recordRiderUses(sheet(), [{ id: 'a', name: 'Sneak Attack', turn: 't1' }]);
    expect(riderUsed(inTurn, 'Sneak Attack', 't1')).toBe(true);
    expect(riderUsed(inTurn, 'Sneak Attack', 't2')).toBe(false);
    expect(riderUsed(inTurn, 'Sneak Attack', null)).toBe(false);
    expect(riderUsed(inTurn, 'Divine Strike', 't1')).toBe(false);
    const byHand = recordRiderUses(inTurn, [{ id: 'b', name: 'Sneak Attack' }]);
    expect(riderUsed(byHand, 'Sneak Attack', null)).toBe(true);
    expect(riderUsed(byHand, 'Sneak Attack', 't2')).toBe(false);
    expect(riderUsed(resetRiderUse(byHand, 'Sneak Attack', null), 'Sneak Attack', null)).toBe(false);
  });

  it('counts a use in its turn where a later turn\'s was recorded first', () => {
    const late = recordRiderUses(sheet(), [{ id: 'a', name: 'Sneak Attack', turn: 't2' }, { id: 'b', name: 'Sneak Attack', turn: 't1' }]);
    expect(riderUsed(late, 'Sneak Attack', 't1')).toBe(true);
    expect(riderUsed(late, 'Sneak Attack', 't2')).toBe(true);
    expect(riderUsed(late, 'Sneak Attack', 't3')).toBe(false);
    expect(riderUsed(late, 'Sneak Attack', null)).toBe(false);
  });

  it('keeps the last twenty', () => {
    const many = recordRiderUses(sheet(), Array.from({ length: 25 }, (_, i) => ({ id: `u${i}`, name: 'Sneak Attack' })));
    expect(many.riderUses!.map((u) => u.id)).toEqual(Array.from({ length: 20 }, (_, i) => `u${i + 5}`));
  });

  it('counts a turn only for a character who fights in it', () => {
    const combat = { active: true, turnId: 't1', combatants: [{ tokenId: 'x', characterId: 'me' }] } as Parameters<typeof riderTurn>[0];
    expect(riderTurn(combat, 'me')).toBe('t1');
    // Held at count 20 the DM's copy names the stop: the turn is still the one it was.
    expect(riderTurn({ ...combat, turnId: 'stop', lairStop: { turnId: 'stop', round: 1, ofTurn: 't1' } }, 'me')).toBe('t1');
    expect(riderTurn(combat, 'other')).toBeNull();
    expect(riderTurn(combat, undefined)).toBeNull();
    expect(riderTurn({ ...combat, active: false }, 'me')).toBeNull();
  });
});
