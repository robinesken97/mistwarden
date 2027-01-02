/**
 * A 5E sheet's rows linked to the Item and Spell Library: what a pick
 * copies, one more of an item already held, the link resolved through the
 * campaign's override, when the library changed, and what applying keeps.
 * Every item and spell here is invented.
 */
import { describe, it, expect } from 'vitest';
import {
  appliedItem, appliedSpell, canEquip, libraryChanged, linkedItem, linkedSpell, withLibraryItem, withLibrarySpell, inventoryParts,
  pickedScrollSpell,
} from '../libraryRows';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';

function item(over: Partial<ItemSummary> = {}): ItemSummary {
  return {
    ...EMPTY_STRUCTURE, id: 'staff', name: 'Ironwood Staff', source: 'custom', gameSystem: null, campaignId: null, kind: 'weapon',
    subtype: 'Simple melee', rarity: null, requiresAttunement: false, attunementNote: null, costCp: 250, weightLb: 4,
    damage: '1d6 bludgeoning', properties: ['Versatile (1d8)'], armorClass: null, strengthReq: null, bonus: null,
    stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-01T10:00:00.000Z', ...over,
  };
}

function spell(over: Partial<SpellSummary> = {}): SpellSummary {
  return {
    id: 'sleet', name: 'Sleet Lance', source: 'custom', gameSystem: null, campaignId: 'c1', level: 2, school: 'Evocation',
    castingTime: '1 action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', concentration: true,
    ritual: false, area: { shape: 'line', sizeFt: 60, widthFt: 5 }, element: 'cold', updatedAt: '2026-12-01T10:00:00.000Z', ...over,
  };
}

describe('an item picked from the library', () => {
  it('is a new row copied from it, its cost in copper as gold pieces, linked to its root', () => {
    expect(withLibraryItem([], item())).toEqual([{
      name: 'Ironwood Staff', quantity: 1, weight: 4, value: 2.5, notes: '1d6 bludgeoning; Versatile (1d8)',
      equippable: true, equipped: false, requiresAttunement: false, attuned: false,
      // The library's own data, which the rules read (rules/fifthEdition.ts itemRowData).
      kind: 'weapon', subtype: 'Simple melee', damage: '1d6 bludgeoning', properties: ['Versatile (1d8)'], 
      libraryItemId: 'staff', libraryAppliedId: 'staff', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    }]);
  });

  it('copied from a campaign override links to the base and records the override as applied', () => {
    const [row] = withLibraryItem([], item({ id: 'our-staff', baseItemId: 'staff', costCp: null, weightLb: null }));
    expect(row).toMatchObject({ libraryItemId: 'staff', libraryAppliedId: 'our-staff' });
    expect(row.value).toBeUndefined();
    expect(row.weight).toBeUndefined();
  });

  it('adds one to the row already linked to the same item, leaving the rest alone', () => {
    const held = [{ name: 'Rope', quantity: 1 }, { name: 'My staff', quantity: 2, notes: 'carved', libraryItemId: 'staff', libraryAppliedId: 'staff' }];
    const next = withLibraryItem(held, item({ id: 'our-staff', baseItemId: 'staff' }));
    expect(next).toHaveLength(2);
    expect(next[1]).toEqual({ ...held[1], quantity: 3 });
    expect(next[0]).toBe(held[0]);
  });
});

// Mistwarden, 2026-12-26: an item its player does not know is a row with the DM's name, linked to the plain item it looks like.
describe('ammunition sold by the bundle', () => {
  const arrows = item({ id: 'arrows', name: 'Arrows (20)', kind: 'gear', subtype: 'Ammunition', costCp: 100, weightLb: 1, damage: null, properties: [] });

  it('goes on the sheet by the piece, and the next bundle on the same row', () => {
    const [row] = withLibraryItem([], arrows);
    expect(row).toMatchObject({ name: 'Arrows', quantity: 20, weight: 0.05, value: 0.05, libraryItemId: 'arrows' });
    expect(withLibraryItem([{ ...row, quantity: 3 }], arrows)).toEqual([{ ...row, quantity: 23 }]);
    expect(appliedItem({ ...row, quantity: 3 }, { ...arrows, weightLb: 2 })).toMatchObject({ name: 'Arrows', quantity: 3, weight: 0.1 });
  });

  it('leaves a row of whole bundles, added before, as it is', () => {
    const old = { name: 'Arrows (20)', quantity: 2, weight: 1, kind: 'gear' as const, libraryItemId: 'arrows' };
    expect(withLibraryItem([old], arrows)).toHaveLength(2);
    expect(appliedItem(old, arrows)).toMatchObject({ name: 'Arrows (20)', quantity: 2, weight: 1, value: 1 });
  });
});

describe('the effects of an item', () => {
  const effects = (amount: number) => [{ name: 'Staff', source: { kind: 'item' as const, name: 'Staff' }, modifiers: [{ kind: 'bonus' as const, target: 'ac' as const, amount }] }];

  it('come with the row, follow the library when it is applied, and are taken off where it has none any more', () => {
    const [row] = withLibraryItem([], item({ effects: effects(1) }));
    expect(row.effects).toEqual(effects(1));
    expect(withLibraryItem([], item({ effects: null }))[0]).not.toHaveProperty('effects');
    expect(appliedItem(row, item({ effects: effects(2) })).effects).toEqual(effects(2));
    expect(appliedItem(row, item()).effects).toEqual([]);
    // Set by hand on the row: the library's price does not cost it its effects.
    expect(appliedItem({ ...row, libraryEffects: undefined }, item({ costCp: 300 })).effects).toEqual(effects(1));
    expect(appliedItem({ name: 'Ironwood Staff' }, item())).not.toHaveProperty('effects');
  });

  it('of a magic variant stay its own: the linked item is only a part of it', () => {
    expect(appliedItem({ name: '+1 Staff', libraryBonus: 1, effects: effects(3) }, item({ effects: effects(1) })).effects).toEqual(effects(3));
  });
});

describe('a row that goes by a name of its own', () => {
  const [picked] = withLibraryItem([], item());
  const slim = { ...picked, name: 'Slim staff' };

  it('takes none of the plain item picked from the library: that gets a row of its own, and the next one adds to it', () => {
    const next = withLibraryItem(withLibraryItem([slim], item()), item());
    expect(next).toEqual([slim, { ...picked, quantity: 2 }]);
  });

  it('nor does one that shows a curse', () => {
    const cursed = { ...picked, curse: { text: 'Kept close', bindsAttunement: true, bindsWearing: false } };
    expect(withLibraryItem([cursed], item())).toEqual([cursed, picked]);
  });

  it('nor does a scroll with a spell picked: the new one is blank', () => {
    const filled = { ...picked, scroll: { spell: 'Fireball' } };
    expect(withLibraryItem([filled], item())).toEqual([filled, picked]);
  });

  it('keeps its name when the library is applied again, and takes the rest', () => {
    expect(appliedItem(slim, item({ costCp: 500 }))).toMatchObject({ name: 'Slim staff', value: 5 });
  });
});

describe('a linked inventory row', () => {
  const row = {
    name: 'My staff', quantity: 3, notes: 'carved', equipped: true, attuned: true, weight: 4, value: 2.5,
    libraryItemId: 'staff', libraryAppliedId: 'staff', librarySyncedAt: '2026-12-01T10:00:00.000Z',
  };

  it('resolves to the campaign\'s override of its item, or to the row applied once the base is gone', () => {
    const override = item({ id: 'our-staff', baseItemId: 'staff' });
    expect(linkedItem([item({ id: 'other' }), override], row)).toBe(override);
    expect(linkedItem([item()], row)?.id).toBe('staff');
    const orphan = item({ id: 'our-staff', baseItemId: null });
    expect(linkedItem([orphan], { ...row, libraryAppliedId: 'our-staff' })).toBe(orphan);
    expect(linkedItem([item({ id: 'other' })], row)).toBeNull();
    expect(linkedItem([item()], { name: 'Free text' })).toBeNull();
  });

  it('is changed when its item was saved after it was copied, or another row now stands for it', () => {
    expect(libraryChanged(row, item())).toBe(false);
    expect(libraryChanged(row, item({ updatedAt: '2026-12-02T10:00:00.000Z' }))).toBe(true);
    expect(libraryChanged(row, item({ id: 'our-staff', baseItemId: 'staff', updatedAt: '2026-11-01T00:00:00.000Z' }))).toBe(true);
    expect(libraryChanged({ ...row, librarySyncedAt: undefined }, item())).toBe(true);
  });

  it('applied again keeps the Two-handed switch, which is the player\'s', () => {
    expect(appliedItem({ ...row, hands: 2 }, item()).hands).toBe(2);
  });

  it('applied again takes the library\'s fields and keeps quantity, equipped, attuned and notes', () => {
    const changed = item({ id: 'our-staff', baseItemId: 'staff', name: 'Ironwood Staff +1', costCp: 50_000, weightLb: 3, requiresAttunement: true, updatedAt: '2026-12-03T00:00:00.000Z' });
    expect(appliedItem(row, changed)).toEqual({
      ...row, name: 'Ironwood Staff +1', value: 500, weight: 3, equippable: true, requiresAttunement: true,
      kind: 'weapon', subtype: 'Simple melee', damage: '1d6 bludgeoning', properties: ['Versatile (1d8)'], 
      libraryItemId: 'staff', libraryAppliedId: 'our-staff', librarySyncedAt: '2026-12-03T00:00:00.000Z',
    });
  });
});

describe('a spell picked from the library', () => {
  it('is a new unprepared row with its level, ritual and concentration, linked to it; once only', () => {
    const rows = withLibrarySpell([], spell());
    expect(rows).toEqual([{
      name: 'Sleet Lance', level: 2, prepared: false, ritual: false, concentration: true,
      librarySpellId: 'sleet', libraryAppliedId: 'sleet', librarySyncedAt: '2026-12-01T10:00:00.000Z',
    }]);
    expect(withLibrarySpell(rows, spell())).toEqual(rows);
  });

  it('is the spell of the character\'s one class that has it on its list', () => {
    const of = (classes: string[], listed: string[]) => withLibrarySpell([], spell({ classes: listed }), { level: 6, classes: classes.map((name) => ({ name, level: 3 })) })[0].class;
    expect(of(['Cleric', 'Wizard'], ['Sorcerer', 'Wizard'])).toBe('Wizard');
    expect(of(['Cleric', 'Wizard'], ['Cleric', 'Wizard'])).toBeUndefined();
    expect(of(['Cleric', 'Wizard'], ['Druid'])).toBeUndefined();
  });

  it('applied again keeps prepared, and resolves by its id', () => {
    const [row] = withLibrarySpell([], spell());
    const prepared = { ...row, prepared: true, name: 'My lance' };
    const changed = spell({ level: 3, ritual: true, updatedAt: '2026-12-04T00:00:00.000Z' });
    expect(linkedSpell([spell({ id: 'x' }), changed], prepared)).toBe(changed);
    expect(libraryChanged(prepared, changed)).toBe(true);
    expect(appliedSpell(prepared, changed)).toEqual({ ...row, prepared: true, level: 3, ritual: true, librarySyncedAt: '2026-12-04T00:00:00.000Z' });
  });
});

describe('canEquip: only what is worn or wielded offers Equip', () => {
  const row = (name: string, over: Record<string, unknown> = {}) => ({ name, ...over });
  it('reads the library kind: weapons, armor and shields, and worn magic items', () => {
    expect(canEquip(row('Ironwood Staff'), item())).toBe(true);
    expect(canEquip(row('Hat'), item({ kind: 'armor', armorClass: '11' }))).toBe(true);
    expect(canEquip(row('Moth Lamp'), item({ kind: 'wondrous', requiresAttunement: true }))).toBe(true);
    expect(canEquip(row('Cloak of Moths'), item({ kind: 'wondrous' }))).toBe(true);
    expect(canEquip(row('Bag of Moths'), item({ kind: 'wondrous' }))).toBe(false);
    for (const kind of ['gear', 'potion', 'scroll', 'tool']) expect(canEquip(row('Thing'), item({ kind }))).toBe(false);
  });
  it('reads a row with no link by its armor data, an attack, an SRD name, or damage and AC in its notes', () => {
    expect(canEquip(row('Clothes, common'))).toBe(false);
    expect(canEquip(row('Book'))).toBe(false);
    expect(canEquip(row('Potion of Healing'))).toBe(false);
    expect(canEquip(row('Ring mail'))).toBe(true);
    expect(canEquip(row('Longbow'))).toBe(true);
    expect(canEquip(row('+1 Longsword'))).toBe(true);
    expect(canEquip(row('Hammer'), null, true)).toBe(true);
    expect(canEquip(row('Odd thing', { notes: '1d6 slashing' }))).toBe(true);
    expect(canEquip(row('Odd thing', { notes: 'AC 12 + Dex modifier' }))).toBe(true);
    expect(canEquip(row('Odd thing', { armor: { kind: 'light', base: 11 } }))).toBe(true);
  });
  it('keeps the flag of a row with no link, reads the kind again for a linked one, and never traps an equipped row', () => {
    expect(canEquip(row('Longbow', { equippable: false }))).toBe(false);
    expect(canEquip(row('Book', { equippable: true }))).toBe(true);
    // written by the library pick or the server's give from the kind alone, so it goes by the kind now
    expect(canEquip(row('Book', { equippable: true }), item({ kind: 'gear' }))).toBe(false);
    expect(canEquip(row('Cloak of Moths', { equippable: false, requiresAttunement: true }), item({ kind: 'wondrous', requiresAttunement: true }))).toBe(true);
    expect(canEquip(row('Clothes, common', { equipped: true }), item({ kind: 'gear' }))).toBe(true);
  });
});

// Mistwarden, 2026-12-14 (p12): an inventory row's meta line, its own values and not its link's.
describe('inventoryParts: the key values of an inventory row', () => {
  const chain = item({ id: 'chain', name: 'Chain Mail', kind: 'armor', subtype: 'Heavy armor', armorClass: '16', damage: null, properties: [] });
  const sword = item({ id: 'sword', name: 'Longsword', kind: 'weapon', subtype: 'Martial melee weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'] });
  const texts = (row: Parameters<typeof inventoryParts>[0], linked: Parameters<typeof inventoryParts>[1]) => inventoryParts(row, linked).map((p) => p.text);
  it('reads an armor variant\'s AC with its bonus, and a shield\'s as a bonus', () => {
    expect(texts({ name: '+1 Chain Mail', armor: { kind: 'heavy', base: 16, bonus: 1 }, libraryBonus: 1 }, chain)).toEqual(['Heavy', 'AC 17']);
    expect(texts({ name: 'Adamantine Armor (Breastplate)', armor: { kind: 'medium', base: 14 } }, null)).toEqual(['Medium', 'AC 14']);
    expect(texts({ name: 'Shield', armor: { kind: 'shield', base: 2 } }, null)).toEqual(['AC +2']);
    // Named by hand, no bonus of its own: the name's, as the sheet's AC counts it; never twice.
    expect(texts({ name: '+1 Chain Mail', armor: { kind: 'heavy', base: 16 } }, null)).toEqual(['Heavy', 'AC 17']);
  });
  it('gives a weapon its category and its die with the damage type; the bonus is in its shown name', () => {
    expect(inventoryParts({ name: '+2 Longsword', libraryBonus: 2 }, sword)).toEqual([{ text: 'Martial' }, { text: '1d8', damageType: 'slashing' }]);
    expect(inventoryParts({ name: 'Longsword', kind: 'weapon', subtype: 'Simple melee weapons', damage: '1d6 bludgeoning' }, sword)).toEqual([{ text: 'Simple' }, { text: '1d6', damageType: 'bludgeoning' }]);
    // Typed by hand: the damage its notes name; the rest of the notes is in the open row.
    expect(inventoryParts({ name: 'Longbow', notes: '1d8 piercing; Ammunition (range 150/600)' }, null)).toEqual([{ text: '1d8', damageType: 'piercing' }]);
    expect(texts({ name: 'Keepsake', notes: 'A gift from home' }, null)).toEqual([]);
  });
  it('gives anything else the facts of its kind: a potion its roll, a wand its charges left, a ring its attunement', () => {
    const potion = item({ id: 'p', name: 'Potion of Healing', kind: 'potion', subtype: null, damage: null, properties: [] });
    expect(texts({ name: 'Potion of Healing', useRoll: '2d4+2' }, potion)).toEqual(['2d4+2']);
    expect(texts({ name: 'Wand of Fire', charges: { max: 7, used: 2, recharge: 'dawn' } }, null)).toEqual(['5 / 7 charges']);
    const ring = item({ id: 'r', name: 'Ring of Protection', kind: 'ring', requiresAttunement: true });
    expect(texts({ name: 'Ring of Protection', attuned: true }, ring)).toEqual(['Attuned']);
    expect(texts({ name: 'Ring of Protection' }, ring)).toEqual(['Attunement']);
  });
});

// Mistwarden, 2026-12-14 (C-p12): a magic variant the GM gave links to its plain item, and is not it.
describe('a magic variant linked to its plain item', () => {
  const chain = item({ id: 'chain', name: 'Chain Mail', kind: 'armor', subtype: 'Heavy armor', armorClass: '16', costCp: 7500, weightLb: 55 });
  const variant = {
    name: '+2 Chain Mail', quantity: 1, value: 6000, weight: 55, armor: { kind: 'heavy' as const, base: 16, bonus: 2 },
    rarity: 'very rare' as const, libraryItemId: 'chain', libraryAppliedId: 'chain', libraryBonus: 2,
  };

  it('takes no plain Chain Mail added from the library: that gets a row of its own', () => {
    const next = withLibraryItem([variant], chain);
    expect(next).toHaveLength(2);
    expect(next[0]).toEqual(variant);
    expect(next[1]).toMatchObject({ name: 'Chain Mail', quantity: 1 });
  });

  it('keeps its name, price and bonus when the library is applied again', () => {
    expect(appliedItem(variant, chain)).toMatchObject({ name: '+2 Chain Mail', value: 6000, rarity: 'very rare', libraryBonus: 2, armor: { base: 16, bonus: 2 } });
  });
});

describe('an SRD wand picked from the library', () => {
  it('takes its charges and the roll each charge past the first adds, as a row the GM gives does', () => {
    const [row] = withLibraryItem([], item({ id: 'wand', name: 'Wand of Fireballs', kind: 'wand', subtype: null, damage: null, properties: [] }));
    expect(row).toMatchObject({ charges: { max: 7, used: 0, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '8d6', useRollPerCharge: '1d6', useRollType: 'fire' });
    const [staff] = withLibraryItem([], item());
    expect(staff).not.toHaveProperty('charges');
  });
});

describe('an SRD healing potion picked from the library', () => {
  it('keeps the roll drinking it makes, which the library does not store', () => {
    const potion = (name: string) => withLibraryItem([], item({ id: 'potion', name, kind: 'potion', subtype: null, damage: null, properties: [] }))[0].useRoll;
    expect([potion('Potion of Healing'), potion('Potion of Supreme Healing'), potion('Potion of Flying')]).toEqual(['2d4+2', '10d4+20', undefined]);
  });
});

describe('the spell picked onto a scroll', () => {
  const row = { name: 'Spell Scroll', quantity: 1, weight: 0, notes: '', equipped: false, requiresAttunement: false, attuned: false, value: 0 };

  it('is added beside a name that does not say it, and only then', () => {
    expect(pickedScrollSpell({ ...row, scroll: { spell: 'Fireball' } })).toBe('Fireball');
    expect(pickedScrollSpell({ ...row, name: 'Spell Scroll (Fireball)', scroll: { spell: 'Fireball' } })).toBeUndefined();
    expect(pickedScrollSpell({ ...row, name: 'Spell Scroll (Fireball)', scroll: { spell: 'Fly' } })).toBe('Fly');
    expect(pickedScrollSpell({ ...row, name: 'Spell Scroll (Fireball)' })).toBeUndefined();
  });
});
