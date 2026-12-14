// Added for Mistwarden on 2026-12-11.
/** The moves slice 2a puts under a tap: hit point deltas, casting per automation mode, attunement, XP. */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData, FifthEditionSpellSlots } from '@/types/game-systems/fifthEdition';
import {
  awardXp, castLevels, castText, changeCoins, changeExhaustion, changeHitPoints, changeHitPointsWithDeathSaves, markSlot, remainingSlots, setMaxHitPoints,
  sheetAfterCast, slotsOnCastMode, spendsOnCast, toggleItemStatus, toggleCondition, toggleDeathSave, xpReachesNextLevel, consumeNamedItem, setItemQuantity,
} from '../sheetMechanics';

const score = { score: 10, modifier: 0 };
const slots = (over: Record<string, { total: number; expended: number }>) => Object.fromEntries(
  ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((l) => [l, over[l] ?? { total: 0, expended: 0 }]),
) as unknown as FifthEditionSpellSlots;
const sheet = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 12, temporary: 5 },
  ...over,
});

describe('hit point deltas', () => {
  it('damage takes temporary hit points first, then current', () => {
    expect(changeHitPoints(sheet(), 'damage', 3).hp).toEqual({ maximum: 20, current: 12, temporary: 2 });
    expect(changeHitPoints(sheet(), 'damage', 9).hp).toEqual({ maximum: 20, current: 8, temporary: 0 });
  });
  it('damage stops at 0', () => {
    expect(changeHitPoints(sheet(), 'damage', 99).hp?.current).toBe(0);
  });
  it('healing stops at the maximum and leaves temporary hit points alone', () => {
    expect(changeHitPoints(sheet(), 'heal', 99).hp).toEqual({ maximum: 20, current: 20, temporary: 5 });
  });
  it('temporary hit points never stack: the higher is kept', () => {
    expect(changeHitPoints(sheet(), 'temp', 3).hp?.temporary).toBe(5);
    expect(changeHitPoints(sheet(), 'temp', 8).hp?.temporary).toBe(8);
  });
  it('applies to the sheet it is given, so a heal and a hit that cross both count', () => {
    const afterHeal = changeHitPoints(sheet(), 'heal', 4);
    expect(changeHitPoints(afterHeal, 'damage', 6).hp).toEqual({ maximum: 20, current: 15, temporary: 0 });
  });
  describe('a buffer pool (Arcane Ward)', () => {
    const warded = (used: number) => sheet({
      featuresAndTraits: [{
        name: 'Arcane Ward', pool: { max: 10, used, recharge: 'long' },
        effects: [{ name: 'Arcane Ward', source: { kind: 'feature', name: 'Arcane Ward' }, modifiers: [{ kind: 'absorb' }] }],
      }],
    } as unknown as Partial<FifthEditionCharacterData>);
    const usedOf = (s: FifthEditionCharacterData) => (s as unknown as { featuresAndTraits: Array<{ pool: { used: number } }> }).featuresAndTraits[0].pool.used;

    it('takes damage first when asked: the pool, then temporary hit points, then current', () => {
      const hit = changeHitPoints(warded(2), 'damage', 12, true);
      expect(usedOf(hit)).toBe(10);
      expect(hit.hp).toEqual({ maximum: 20, current: 12, temporary: 1 });
      expect(changeHitPoints(warded(0), 'damage', 19, true).hp).toEqual({ maximum: 20, current: 8, temporary: 0 });
    });
    it('is left alone without the flag, by healing and by temporary hit points', () => {
      expect(usedOf(changeHitPoints(warded(2), 'damage', 4))).toBe(2);
      expect(usedOf(changeHitPoints(warded(2), 'heal', 4, true))).toBe(2);
      expect(usedOf(changeHitPoints(warded(2), 'temp', 9, true))).toBe(2);
    });
    it('owes no death save for damage it took, and every one for damage it did not', () => {
      const down = (used: number) => ({ ...warded(used), hp: { maximum: 20, current: 0, temporary: 0 } }) as FifthEditionCharacterData;
      expect(changeHitPointsWithDeathSaves(down(0), 'damage', 4, { deathSaves: 'auto' }).sheet.deathSaves).toBeUndefined();
      expect(changeHitPointsWithDeathSaves(down(8), 'damage', 4, { deathSaves: 'auto' }).sheet.deathSaves).toEqual({ successes: 0, failures: 1 });
      // The Table preset keeps effects by hand: the pool is the player's to spend.
      expect(usedOf(changeHitPointsWithDeathSaves(down(0), 'damage', 4, { effects: 'manual' }).sheet)).toBe(0);
    });
  });
  it('refuses an amount that is not a whole number of 1 or more', () => {
    expect(() => changeHitPoints(sheet(), 'damage', 0)).toThrow();
    expect(() => changeHitPoints(sheet(), 'heal', 1.5)).toThrow();
    expect(() => changeHitPoints(sheet({ hp: undefined }), 'heal', 1)).toThrow();
  });
  it('a lower maximum pulls current hit points down with it', () => {
    expect(setMaxHitPoints(sheet(), 10).hp).toEqual({ maximum: 10, current: 10, temporary: 5 });
    expect(setMaxHitPoints(sheet(), 30).hp?.current).toBe(12);
    expect(() => setMaxHitPoints(sheet(), 0)).toThrow();
  });
});

describe('death saves', () => {
  it('a pip marks up to itself, and the last marked one clears', () => {
    const s = sheet({ deathSaves: { successes: 0, failures: 1 } });
    expect(toggleDeathSave(s, 'successes', 1).deathSaves?.successes).toBe(2);
    expect(toggleDeathSave(toggleDeathSave(s, 'successes', 1), 'successes', 1).deathSaves?.successes).toBe(1);
    expect(toggleDeathSave(s, 'failures', 0).deathSaves?.failures).toBe(0);
  });
});

describe('slot pips', () => {
  const s = sheet({ spellcasting: { slots: slots({ 1: { total: 4, expended: 1 } }) } });
  it('marks one used and one free', () => {
    expect(remainingSlots(markSlot(s, 1, true), 1)).toBe(2);
    expect(remainingSlots(markSlot(s, 1, false), 1)).toBe(4);
    expect(remainingSlots(markSlot(markSlot(s, 1, false), 1, false), 1)).toBe(4);
  });
});

describe('casting by automation mode', () => {
  const s = sheet({ spellcasting: { slots: slots({ 1: { total: 2, expended: 0 }, 3: { total: 2, expended: 2 }, 4: { total: 1, expended: 0 } }) } });
  it('reads the mode, auto when the campaign never set it', () => {
    expect(slotsOnCastMode(undefined)).toBe('auto');
    expect(slotsOnCastMode({})).toBe('auto');
    expect(slotsOnCastMode({ slotsOnCast: 'manual' })).toBe('manual');
  });
  it('auto spends, suggest asks, manual leaves', () => {
    expect(spendsOnCast('auto')).toBe('spend');
    expect(spendsOnCast('suggest')).toBe('ask');
    expect(spendsOnCast('manual')).toBe('leave');
  });
  it('spends one slot of the chosen level only when told to', () => {
    expect(remainingSlots(sheetAfterCast(s, 1, true), 1)).toBe(1);
    expect(sheetAfterCast(s, 1, false)).toBe(s);
  });
  it('refuses a level with no slot left', () => {
    expect(() => sheetAfterCast(s, 3, true)).toThrow(/No level 3/);
  });
  it('lists the levels from the spell up, with what is left', () => {
    expect(castLevels(s, 2)).toEqual([{ level: 3, left: 0 }, { level: 4, left: 1 }]);
    expect(castLevels(s, 1)).toEqual([{ level: 1, left: 2 }, { level: 3, left: 0 }, { level: 4, left: 1 }]);
    expect(castLevels(sheet(), 2)).toEqual([{ level: 2, left: 0 }]);
  });
  it('words the log line', () => {
    expect(castText('Fireball', { level: 3 })).toBe('casts Fireball (3rd level)');
    expect(castText('Detect Magic', 'ritual')).toBe('casts Detect Magic (ritual)');
    expect(castText('Light', null)).toBe('casts Light');
  });
});

describe('item status and the attunement cap', () => {
  const row = (name: string, over = {}) => ({ name, quantity: 1, ...over });
  it('equips and unequips an item that needs no attunement', () => {
    const s = sheet({ inventory: [row('Dagger')] });
    expect(toggleItemStatus(s, 0, 'Dagger', 'equip').inventory?.[0].equipped).toBe(true);
    expect(toggleItemStatus(toggleItemStatus(s, 0, 'Dagger', 'equip'), 0, 'Dagger', 'equip').inventory?.[0].equipped).toBe(false);
    expect(() => toggleItemStatus(s, 0, 'Dagger', 'attune')).toThrow(/needs no attunement/);
  });
  it('equips and attunes independently: one tap never drops both', () => {
    let s = sheet({ inventory: [row('Ring', { requiresAttunement: true })] });
    s = toggleItemStatus(s, 0, 'Ring', 'attune');
    expect(s.inventory?.[0]).toMatchObject({ attuned: true });
    expect(s.inventory?.[0].equipped).toBeFalsy();
    s = toggleItemStatus(s, 0, 'Ring', 'equip');
    expect(s.inventory?.[0]).toMatchObject({ equipped: true, attuned: true });
    s = toggleItemStatus(s, 0, 'Ring', 'equip');
    expect(s.inventory?.[0]).toMatchObject({ equipped: false, attuned: true });
    s = toggleItemStatus(s, 0, 'Ring', 'attune');
    expect(s.inventory?.[0]).toMatchObject({ equipped: false, attuned: false });
  });
  it('attunes a fourth: past three is the table\'s call', () => {
    const attuned = [1, 2, 3].map((n) => row(`Item ${n}`, { requiresAttunement: true, equipped: true, attuned: true }));
    const s = sheet({ inventory: [...attuned, row('Fourth', { requiresAttunement: true, equipped: true })] });
    expect(toggleItemStatus(s, 3, 'Fourth', 'attune').inventory?.[3].attuned).toBe(true);
  });
  it('refuses a row that is no longer the one tapped', () => {
    expect(() => toggleItemStatus(sheet({ inventory: [row('Other')] }), 0, 'Dagger', 'equip')).toThrow(/changed meanwhile/);
    expect(() => consumeNamedItem(sheet({ inventory: [row('Other')] }), 0, 'Potion')).toThrow();
  });
  it('drinking takes one from the quantity', () => {
    const s = sheet({ inventory: [row('Potion', { quantity: 2 })] });
    expect(consumeNamedItem(s, 0, 'Potion').inventory?.[0].quantity).toBe(1);
  });
});

// Mistwarden, 2026-12-14 (p12): the quantity select at an inventory row's end.
describe('an item quantity set from its row', () => {
  const sheet = { inventory: [{ name: 'Arrows', quantity: 20 }] } as never;
  it('sets a whole number of at least one, checked against the name', () => {
    expect(setItemQuantity(sheet, 0, 'Arrows', 12).inventory![0].quantity).toBe(12);
    expect(setItemQuantity(sheet, 0, 'Arrows', 20)).toBe(sheet);
    expect(() => setItemQuantity(sheet, 0, 'Arrows', 0)).toThrow();
    expect(() => setItemQuantity(sheet, 0, 'Arrows', 1.5)).toThrow();
    expect(() => setItemQuantity(sheet, 0, 'Bolts', 3)).toThrow(/changed meanwhile/);
  });
});

describe('coins, conditions, exhaustion', () => {
  it('changes coins by a delta, never below none', () => {
    expect(changeCoins(sheet({ currency: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 } }), 'gp', -9).currency?.gp).toBe(0);
    expect(changeCoins(sheet(), 'sp', 3).currency?.sp).toBe(3);
  });
  it('toggles a condition without regard to case', () => {
    expect(toggleCondition(sheet({ conditions: ['poisoned'] }), 'Poisoned').conditions).toEqual([]);
    expect(toggleCondition(sheet(), 'Prone').conditions).toEqual(['Prone']);
  });
  it('keeps exhaustion between 0 and 6', () => {
    expect(changeExhaustion(sheet({ exhaustionLevel: 6 }), 1).exhaustionLevel).toBe(6);
    expect(changeExhaustion(sheet(), -1).exhaustionLevel).toBe(0);
    expect(changeExhaustion(sheet({ exhaustionLevel: 2 }), 1).exhaustionLevel).toBe(3);
  });
});

describe('XP thresholds', () => {
  it('reaches the next level at its threshold: 900 from level 2, 2700 from level 3', () => {
    expect(xpReachesNextLevel(sheet({ level: 3, experiencePoints: 2699 }))).toBe(false);
    expect(xpReachesNextLevel(sheet({ level: 3, experiencePoints: 2700 }))).toBe(true);
    expect(xpReachesNextLevel(sheet({ level: 1, experiencePoints: 300 }))).toBe(true);
    expect(xpReachesNextLevel(sheet({ level: 3 }))).toBe(false);
  });
  it('never at level 20', () => {
    expect(xpReachesNextLevel(sheet({ level: 20, experiencePoints: 999999 }))).toBe(false);
  });
  it('awards onto what the sheet holds now', () => {
    expect(awardXp(sheet({ experiencePoints: 100 }), 250).experiencePoints).toBe(350);
    expect(awardXp(sheet(), 50).experiencePoints).toBe(50);
    expect(() => awardXp(sheet(), 0)).toThrow();
  });
});
