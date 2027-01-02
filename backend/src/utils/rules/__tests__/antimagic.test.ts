// Added for Mistwarden on 2027-01-02.
/** Where no magic works: what counts of a sheet and of the effects on a creature (effects/antimagic.ts). */
import { collectModifiers, collectTriggers, counting, deriveAttacks } from '../effects';
import { inAntimagic, isMagicEffect, isMagicRow, plainRow } from '../effects/antimagic';
import type { Effect } from '../effects/model';
import { srdSpellEffect } from '../effects/srdSpells';
import { fifthEditionArmorClassBreakdown } from '../fifthEdition';

const field: Effect = { name: 'Antimagic Field', source: { kind: 'area', name: 'Antimagic Field', id: 'a' }, modifiers: [{ kind: 'knack', does: 'noMagic' }] };
const scores = { strength: { score: 16 }, dexterity: { score: 10 }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } };
const sheet = (...inventory: object[]) => ({ level: 5, proficiencyBonus: 3, stats: scores, inventory: inventory.map((row) => ({ equipped: true, ...row })) });
const acOf = (data: unknown, applied: Effect[]) => fifthEditionArmorClassBreakdown(data, collectModifiers({ sheet: data, applied })).total;

it('a spell on the creature does not count, and counts again outside', () => {
  const data = sheet();
  const shield = srdSpellEffect('Shield of Faith')!;
  expect(acOf(data, [shield])).toBe(12);
  expect(acOf(data, [shield, field])).toBe(10);
  expect(counting([shield, field])).toEqual([field]);
});

it('a field switched off suppresses nothing', () => {
  expect(inAntimagic([{ ...field, off: true }])).toBe(false);
});

it('magic armor is the plain one, by its name and by its bonus', () => {
  const chain = { kind: 'heavy', base: 16 };
  for (const row of [{ name: '+1 Chain Mail', armor: chain }, { name: 'Chain Mail', rarity: 'rare', armor: { ...chain, bonus: 1 } }]) {
    expect(acOf(sheet(row), [])).toBe(17);
    expect(acOf(sheet(row), [field])).toBe(16);
  }
});

it('a ring gives nothing, and the plain shield beside it still does', () => {
  const data = sheet({ name: 'Ring of Protection', requiresAttunement: true, attuned: true }, { name: 'Shield', armor: { kind: 'shield', base: 2 } });
  expect(acOf(data, [])).toBe(13);
  expect(acOf(data, [field])).toBe(12);
});

it('a magic weapon hits as the plain one, whose row keeps its name', () => {
  const data = sheet({ name: '+2 Longsword' });
  const attack = (applied: Effect[]) => deriveAttacks(data, collectModifiers({ sheet: data, applied }))[0];
  expect([attack([]).name, attack([]).attackBonus]).toEqual(['+2 Longsword', attack([field]).attackBonus + 2]);
  expect(attack([field]).name).toBe('+2 Longsword');
});

it('an item\'s trigger does not act', () => {
  const effect: Effect = { name: 'Sting', source: { kind: 'item', name: 'Sting' }, modifiers: [], trigger: { on: 'hit', action: { damage: { count: 1, sides: 6 } } } as Effect['trigger'] };
  const data = sheet({ name: 'Dagger', rarity: 'rare', effects: [effect] });
  expect(collectTriggers({ sheet: data }, 'hit')).toHaveLength(1);
  expect(collectTriggers({ sheet: data, applied: [field] }, 'hit')).toHaveLength(0);
});

it('tells magic from what is not', () => {
  const by = (kind: 'spell' | 'item' | 'feature' | 'area', name: string) => isMagicEffect({ source: { kind, name } });
  expect([by('spell', 'Bless'), by('item', 'Potion of Heroism'), by('item', 'Net'), by('item', 'Basic Poison'), by('feature', 'Rage'), by('area', 'Web')]).toEqual([true, true, false, false, false, false]);
  expect([isMagicRow({ name: 'Rope' }), isMagicRow({ name: 'Net' }), isMagicRow({ name: 'Rope', rarity: 'common' }), isMagicRow({ name: 'Shield', bonus: 1 }), isMagicRow(null)]).toEqual([false, false, true, true, false]);
  expect(plainRow({ name: 'Longsword, +1', bonus: 1 })).toMatchObject({ name: 'Longsword', bonus: 0, effectsOff: true });
});

it('an artifact works there all the same', () => {
  const data = sheet({ name: '+3 Longsword', rarity: 'artifact' }, { name: 'Ring', rarity: 'artifact', acBonus: 2 });
  const mods = collectModifiers({ sheet: data, applied: [field] });
  expect(deriveAttacks(data, mods)[0].attackBonus).toBe(deriveAttacks(data, collectModifiers({ sheet: data }))[0].attackBonus);
  expect(acOf(data, [field])).toBe(12);
});
