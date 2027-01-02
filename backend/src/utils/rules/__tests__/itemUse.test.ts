// Added for Mistwarden on 2026-12-18 (C4).
/**
 * utils/rules/itemUse.ts: ammunition (SRD 5.1 Weapon Properties, Ammunition),
 * spells cast from wands and staffs (Magic Items, Spells; each item's text),
 * the Spell Scroll; and the file's byte-for-byte copy in the frontend.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  ammoKindOf, chargesOf, isMagic, itemSpellCast, itemSpellsOf, levelWord, onClassList, quantityOf, readScroll, recoverAmmunition, scrollSpellOf,
  abilityBookOf, ANTITOXIN_EFFECT, attacksWithoutRow, readAbilityBook, curseBroken, gearLeft, healersKitOn, overAttuned, secondCopyAttuned, withStoredCurses, spendGear, usedGearOf,
  scrollUsedUp, spendAmmunition, spendItemCharges, useUpOne, usesAmmunition, weaponAmmoKind, SPELL_SCROLL_NUMBERS, SRD_ITEM_SPELLS, type UseRow,
  burningGearOf, burningLight, healingPotionOf,
} from '../itemUse';
import { SRD_CHARGED_ITEMS } from '../effects/chargedItems';
import { SRD_SPELL_NAMES } from '../effects/srdSpellNames';

describe('the SRD spell names', () => {
  it('are those of the library fixture, every one', () => {
    const facts = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../frontend/src/utils/__tests__/fixtures/srdSpellFacts.json'), 'utf8')) as { rows: [string][] };
    expect([...SRD_SPELL_NAMES].sort()).toEqual(facts.rows.map(([name]) => name.toLowerCase().replace(/\u2019/g, "'")).sort());
  });
});

describe('the item-use rules file', () => {
  it('is the same file in the browser and on the server', () => {
    const backend = readFileSync(path.resolve(__dirname, '../itemUse.ts'), 'utf8');
    const frontend = readFileSync(path.resolve(__dirname, '../../../../../frontend/src/utils/rules/itemUse.ts'), 'utf8');
    expect(frontend).toBe(backend);
  });
});

const longbow: UseRow = { name: 'Longbow', properties: ['Ammunition (range 150/600)', 'Heavy', 'Two-handed'] };
const crossbow: UseRow = { name: 'Light Crossbow', properties: ['Ammunition (range 80/320)', 'Loading', 'Two-handed'] };

describe('ammunition', () => {
  it('reads which weapons fire it and which ammunition they fire', () => {
    expect(usesAmmunition(longbow)).toBe(true);
    expect(usesAmmunition({ properties: ['Finesse', 'Light', 'Thrown (range 20/60)'] })).toBe(false);
    expect(weaponAmmoKind(longbow)).toBe('arrow');
    expect(weaponAmmoKind({ name: '+1 Shortbow' })).toBe('arrow');
    expect(weaponAmmoKind(crossbow)).toBe('bolt');
    expect(weaponAmmoKind({ name: 'Hand Crossbow' })).toBe('bolt');
    expect(weaponAmmoKind({ name: 'Sling' })).toBe('bullet');
    expect(weaponAmmoKind({ name: 'Blowgun' })).toBe('needle');
    expect(weaponAmmoKind({ name: 'Star Thrower' })).toBeNull();
  });

  it('knows an ammunition row by its name, a magic one too, and not a shield named for arrows', () => {
    expect(ammoKindOf({ name: 'Arrows' })).toBe('arrow');
    expect(ammoKindOf({ name: '+1 Arrows' })).toBe('arrow');
    expect(ammoKindOf({ name: 'Arrow of Slaying' })).toBe('arrow');
    expect(ammoKindOf({ name: 'Crossbow bolts' })).toBe('bolt');
    expect(ammoKindOf({ name: 'Sling bullets (20)' })).toBe('bullet');
    expect(ammoKindOf({ name: 'Blowgun needles' })).toBe('needle');
    expect(ammoKindOf({ name: 'Arrow-Catching Shield' })).toBeNull();
    expect(ammoKindOf({ name: 'Rope' })).toBeNull();
    expect(ammoKindOf({ name: 'Elven arrows', subtype: 'Ammunition' })).toBe('arrow');
  });

  it('spends one piece of the matching row on an attack, and counts it as expended', () => {
    const inventory: UseRow[] = [longbow, { name: 'Crossbow bolts', quantity: 10 }, { name: 'Arrows', quantity: 20 }];
    const shot = spendAmmunition(inventory, 0);
    expect(shot).toMatchObject({ ok: true, index: 2, left: 19 });
    if (!shot.ok) throw new Error(shot.error);
    expect(shot.inventory[2]).toEqual({ name: 'Arrows', quantity: 19, ammoSpent: 1 });
    expect(shot.inventory[1]).toBe(inventory[1]);
    expect(inventory[2]).toEqual({ name: 'Arrows', quantity: 20 });
    const again = spendAmmunition(shot.inventory, 0);
    expect(again.ok && again.inventory[2]).toEqual({ name: 'Arrows', quantity: 18, ammoSpent: 2 });
  });

  it('fires plain ammunition before magic ammunition, and a picked row when one is named', () => {
    const inventory: UseRow[] = [longbow, { name: '+1 Arrows', quantity: 5, libraryBonus: 1 }, { name: 'Arrows', quantity: 3 }];
    expect(spendAmmunition(inventory, 0)).toMatchObject({ ok: true, index: 2 });
    expect(spendAmmunition(inventory, 0, 1)).toMatchObject({ ok: true, index: 1, left: 4 });
  });

  it('takes a row typed by hand at its name: "+1 Arrows" is magic without a bonus or a rarity', () => {
    for (const name of ['+1 Arrows', 'Arrows +2', 'Arrows (+1)', 'Arrow of Slaying']) expect([name, isMagic({ name, quantity: 5 })]).toEqual([name, true]);
    for (const name of ['Arrows', 'Arrows (20)', 'Crossbow bolts']) expect([name, isMagic({ name, quantity: 5 })]).toEqual([name, false]);
    const inventory: UseRow[] = [longbow, { name: '+1 Arrows', quantity: 5 }, { name: 'Arrows', quantity: 3 }];
    expect(spendAmmunition(inventory, 0)).toMatchObject({ ok: true, index: 2 });
  });

  it('refuses ammunition the weapon does not fire, and a weapon without the property', () => {
    const inventory: UseRow[] = [longbow, { name: 'Crossbow bolts', quantity: 10 }, { name: 'Dagger', properties: ['Finesse'] }];
    expect(spendAmmunition(inventory, 0, 1)).toEqual({ ok: false, error: 'Longbow fires arrows, not crossbow bolts' });
    expect(spendAmmunition(inventory, 2)).toEqual({ ok: false, error: 'Dagger does not fire ammunition' });
    expect(spendAmmunition(inventory, 0, 2)).toEqual({ ok: false, error: 'That item is no ammunition' });
    expect(spendAmmunition(inventory, 7)).toEqual({ ok: false, error: 'No item at that place in the inventory' });
  });

  it('warns, and spends nothing, when none is left', () => {
    const inventory: UseRow[] = [longbow, { name: 'Arrows', quantity: 0, ammoSpent: 20 }];
    expect(spendAmmunition(inventory, 0)).toEqual({ ok: true, index: null, inventory, left: 0, warning: 'No arrows left for Longbow' });
    expect(spendAmmunition(inventory, 0, 1)).toMatchObject({ ok: true, index: null, warning: 'No Arrows left' });
  });

  it('keeps the row at none after the last piece, with a warning', () => {
    const shot = spendAmmunition([longbow, { name: 'Arrows', quantity: 1 }], 0);
    expect(shot).toMatchObject({ ok: true, index: 1, left: 0, warning: 'That was the last of the Arrows' });
    expect(shot.ok && shot.inventory[1]).toEqual({ name: 'Arrows', quantity: 0, ammoSpent: 1 });
  });

  it('gives a weapon of an unknown name the first ammunition row with some', () => {
    const inventory: UseRow[] = [{ name: 'Star Thrower', properties: ['Ammunition'] }, { name: 'Sling bullets', quantity: 0 }, { name: 'Crossbow bolts', quantity: 2 }];
    expect(spendAmmunition(inventory, 0)).toMatchObject({ ok: true, index: 2, left: 1 });
  });

  it('recovers half the expended ammunition, rounded down, and starts the count over', () => {
    const inventory: UseRow[] = [longbow, { name: 'Arrows', quantity: 2, ammoSpent: 7 }, { name: 'Crossbow bolts', quantity: 0, ammoSpent: 1 }, { name: 'Rope' }];
    const { inventory: after, recovered } = recoverAmmunition(inventory);
    expect(recovered).toEqual([{ index: 1, name: 'Arrows', count: 3 }, { index: 2, name: 'Crossbow bolts', count: 0 }]);
    expect(after[1]).toEqual({ name: 'Arrows', quantity: 5 });
    expect(after[2]).toEqual({ name: 'Crossbow bolts', quantity: 0 });
    expect(after[3]).toBe(inventory[3]);
    expect(recoverAmmunition(after).recovered).toEqual([]);
  });

  it('counts an unset quantity as one', () => {
    expect(quantityOf({})).toBe(1);
    expect(quantityOf({ quantity: 0 })).toBe(0);
  });
});

const wielder = { saveDc: 14, attackBonus: 6, abilityModifier: 3 };

describe('spells cast from items', () => {
  it('lists the SRD wands and staffs that cast spells, each with charges in the charge table', () => {
    for (const name of Object.keys(SRD_ITEM_SPELLS)) expect(SRD_CHARGED_ITEMS[name]).toBeDefined();
    expect(itemSpellsOf({ name: 'Staff of Fire' })?.spells.map((s) => [s.name, s.charges])).toEqual([['Burning Hands', 1], ['Fireball', 3], ['Wall of Fire', 4]]);
    expect(itemSpellsOf({ name: 'Rope' })).toBeUndefined();
  });

  it('casts a wand spell at its level for one charge, a level higher for each charge more, with the wand\'s DC', () => {
    expect(itemSpellCast({ name: 'Wand of Fireballs' }, 'Fireball', wielder)).toEqual({ ok: true, spell: 'Fireball', level: 3, charges: 1, from: 'item', saveDc: 15 });
    expect(itemSpellCast({ name: 'Wand of Fireballs' }, 'fireball', wielder, 3)).toMatchObject({ ok: true, level: 5, charges: 3, saveDc: 15 });
    expect(itemSpellCast({ name: 'Wand of Magic Missiles' }, 'Magic Missile', wielder, 2)).toEqual({ ok: true, spell: 'Magic Missile', level: 2, charges: 2, from: 'item' });
    expect(itemSpellCast({ name: 'Wand of Fireballs' }, 'Fireball', wielder, 8)).toEqual({ ok: false, error: 'Wand of Fireballs casts Fireball at level 9 at most' });
  });

  it('uses the wielder\'s numbers for a staff that says so, and holds Cure Wounds to 4th level', () => {
    expect(itemSpellCast({ name: 'Staff of Healing' }, 'Cure Wounds', wielder, 4)).toEqual({ ok: true, spell: 'Cure Wounds', level: 4, charges: 4, from: 'wielder', ...wielder });
    expect(itemSpellCast({ name: 'Staff of Healing' }, 'Cure Wounds', wielder, 5)).toEqual({ ok: false, error: 'Staff of Healing casts Cure Wounds at level 4 at most' });
    expect(itemSpellCast({ name: 'Staff of Fire' }, 'Fireball', wielder)).toMatchObject({ ok: true, level: 3, charges: 3, saveDc: 14, attackBonus: 6 });
  });

  it('casts a spell at the level the item names, and one that costs no charge', () => {
    expect(itemSpellCast({ name: 'Staff of Power' }, 'Fireball', wielder)).toMatchObject({ ok: true, level: 5, charges: 5 });
    expect(itemSpellCast({ name: 'Staff of Frost' }, 'Wall of Ice', wielder)).toMatchObject({ ok: true, level: 6, charges: 4 });
    expect(itemSpellCast({ name: 'Staff of the Magi' }, 'Light', wielder)).toMatchObject({ ok: true, level: 0, charges: 0 });
  });

  it('refuses a spell the item does not cast, a cost it does not take, and an item that casts none', () => {
    expect(itemSpellCast({ name: 'Staff of Fire' }, 'Cone of Cold', wielder)).toEqual({ ok: false, error: 'Staff of Fire does not cast Cone of Cold' });
    expect(itemSpellCast({ name: 'Staff of Fire' }, 'Fireball', wielder, 4)).toEqual({ ok: false, error: 'Fireball takes 3 charges' });
    expect(itemSpellCast({ name: 'Wand of Fireballs' }, 'Fireball', wielder, 0)).toEqual({ ok: false, error: 'Fireball takes at least 1 charge' });
    expect(itemSpellCast({ name: 'Wand of Paralysis' }, 'Hold Person', wielder)).toEqual({ ok: false, error: 'Wand of Paralysis casts no spells' });
  });

  it('reads an item\'s own list before the SRD\'s', () => {
    const row = { name: 'Rod of Embers', itemSpells: { from: 'item' as const, saveDc: 13, attackBonus: 5, spells: [{ name: 'Fire Bolt', level: 0, charges: 1 }] } };
    expect(itemSpellCast(row, 'Fire Bolt', wielder)).toEqual({ ok: true, spell: 'Fire Bolt', level: 0, charges: 1, from: 'item', saveDc: 13, attackBonus: 5 });
  });
});

describe('charges', () => {
  const wand = { name: 'Wand of Fireballs', charges: { max: 7, used: 5, recharge: 'dawn', rechargeRoll: '1d6+1' } };

  it('spends charges and says what is left', () => {
    const spent = spendItemCharges(wand, 1);
    expect(spent).toEqual({ ok: true, row: { ...wand, charges: { ...wand.charges, used: 6 } }, left: 1, lastChargeD20: false });
  });

  it('asks for the d20 when the last charge of an item whose text says so is spent', () => {
    expect(spendItemCharges(wand, 2)).toMatchObject({ ok: true, left: 0, lastChargeD20: true });
    expect(spendItemCharges({ name: 'Wand of Magic Detection', charges: { max: 3, used: 2, recharge: 'dawn' } }, 1)).toMatchObject({ ok: true, left: 0, lastChargeD20: false });
  });

  it('refuses more charges than are left, and an item without charges', () => {
    expect(spendItemCharges(wand, 3)).toEqual({ ok: false, error: 'Wand of Fireballs has 2 charges left' });
    expect(spendItemCharges({ name: 'Rope' }, 1)).toEqual({ ok: false, error: 'Rope has no charges' });
  });

  it('gives a stored SRD row without charges its full charges', () => {
    expect(chargesOf({ name: 'Staff of Fire' })).toEqual({ max: 10, used: 0, recharge: 'dawn', rechargeRoll: '1d6+4' });
    expect(spendItemCharges({ name: 'Staff of Fire' }, 3)).toMatchObject({ ok: true, left: 7, row: { charges: { max: 10, used: 3 } } });
  });
});

describe('the Spell Scroll', () => {
  it('reads the spell and level off a row', () => {
    expect(scrollSpellOf({ name: 'Spell Scroll (Fireball)', subtype: 'Level 3' })).toEqual({ spell: 'Fireball', level: 3 });
    expect(scrollSpellOf({ name: 'Spell Scroll: Shield' })).toEqual({ spell: 'Shield', level: null });
    expect(scrollSpellOf({ name: 'Spell Scroll (3rd Level)' })).toEqual({ spell: null, level: 3 });
    expect(scrollSpellOf({ name: 'Spell Scroll', scroll: { spell: 'Light', level: 0 } })).toEqual({ spell: 'Light', level: 0 });
    expect(scrollSpellOf({ name: 'Scroll case' })).toBeNull();
    expect(scrollSpellOf({ name: 'Scroll of Fireball' })).toEqual({ spell: 'Fireball', level: null });
    // The straight apostrophe the Spell Library writes, whichever the row's name has.
    expect(scrollSpellOf({ name: 'scroll of Hunter\u2019s Mark', subtype: 'Level 1' })).toEqual({ spell: "Hunter's Mark", level: 1 });
    expect(scrollSpellOf({ name: 'Spell Scroll (Hunter\u2019s Mark)' })).toEqual({ spell: "Hunter's Mark", level: null });
    // An item with charges is used again and again: no Spell Scroll, whatever its name says.
    expect(scrollSpellOf({ name: 'Scroll of Sending', charges: { max: 3, used: 0, recharge: 'dawn' } })).toBeNull();
    expect(scrollSpellOf({ name: 'Scroll of Protection from Energy (3rd level)' })).toEqual({ spell: 'Protection from Energy', level: 3 });
    for (const name of ['Scroll of Protection', 'Scroll of Protection (Fiends)', 'Scroll of Summoning', 'Scroll of the Ancients']) {
      expect(scrollSpellOf({ name })).toBeNull();
    }
    expect(levelWord('Cantrip')).toBe(0);
    expect(levelWord('9th-level')).toBe(9);
  });

  it('gives the save DC and attack bonus of the Spell Scroll table', () => {
    expect(SPELL_SCROLL_NUMBERS.map((n) => n.saveDc)).toEqual([13, 13, 13, 15, 15, 17, 17, 18, 18, 19]);
    expect(SPELL_SCROLL_NUMBERS.map((n) => n.attackBonus)).toEqual([5, 5, 5, 7, 7, 9, 9, 10, 10, 11]);
  });

  it('casts a spell the reader can cast, a cantrip whatever their slots', () => {
    expect(readScroll({ level: 3, onClassList: true, highestSlot: 3 })).toEqual({ outcome: 'cast', saveDc: 15, attackBonus: 7 });
    expect(readScroll({ level: 0, onClassList: true, highestSlot: 0 })).toEqual({ outcome: 'cast', saveDc: 13, attackBonus: 5 });
  });

  it('asks for a check of DC 10 + the level above the reader\'s slots, and a failure loses the spell', () => {
    expect(readScroll({ level: 5, onClassList: true, highestSlot: 3 })).toEqual({ outcome: 'check', dc: 15 });
    expect(readScroll({ level: 5, onClassList: true, highestSlot: 3, check: 15 })).toEqual({ outcome: 'cast', saveDc: 17, attackBonus: 9 });
    expect(readScroll({ level: 5, onClassList: true, highestSlot: 3, check: 14 })).toEqual({ outcome: 'failed', dc: 15 });
  });

  it('is unintelligible off the reader\'s class list, and kept', () => {
    const reading = readScroll({ level: 1, onClassList: false, highestSlot: 9 });
    expect(reading).toEqual({ outcome: 'unintelligible' });
    expect(scrollUsedUp(reading)).toBe(false);
    expect(scrollUsedUp({ outcome: 'failed', dc: 12 })).toBe(true);
    expect(scrollUsedUp({ outcome: 'check', dc: 12 })).toBe(false);
  });

  it('tells the class list from the library\'s, and says when it cannot', () => {
    expect(onClassList(['Sorcerer', 'Wizard'], ['wizard'])).toBe(true);
    expect(onClassList(['Cleric'], ['Fighter', 'Wizard'])).toBe(false);
    expect(onClassList([], ['Wizard'])).toBeNull();
  });

  it('uses up one of the row, the row gone at none', () => {
    const inventory: UseRow[] = [{ name: 'Spell Scroll (Light)', quantity: 2 }, { name: 'Rope' }];
    expect(useUpOne(inventory, 0)).toEqual([{ name: 'Spell Scroll (Light)', quantity: 1 }, { name: 'Rope' }]);
    expect(useUpOne([{ name: 'Spell Scroll (Light)' }, { name: 'Rope' }], 0)).toEqual([{ name: 'Rope' }]);
  });
});

describe('the attacks once a row is gone', () => {
  const of = (inventoryIndex: number, name = 'Club') => ({ name, damageRoll: '1d4+2', mode: 'manual', derivedFrom: { inventoryIndex, libraryItemId: `lib-${inventoryIndex}` } });
  const typed = { name: 'Bite', damageRoll: '1d6' };
  const feature = { name: 'Claws', derivedFrom: { feature: 'Claws' } };

  it('go with their rows: later ones one down, the gone row\'s own typed from now on', () => {
    const offHand = { ...of(2), derivedFrom: { inventoryIndex: 2, feature: 'Off-hand' } };
    expect(attacksWithoutRow([of(0), of(1, 'Dagger'), offHand, of(3)], 1)).toEqual([
      of(0), { name: 'Dagger', damageRoll: '1d4+2', mode: 'manual' }, { ...offHand, derivedFrom: { inventoryIndex: 1, feature: 'Off-hand' } },
      { ...of(3), derivedFrom: { inventoryIndex: 2, libraryItemId: 'lib-3' } },
    ]);
  });

  it('tell two rows of one name apart by their place', () => {
    expect(attacksWithoutRow([of(0), of(1)], 0)).toEqual([{ name: 'Club', damageRoll: '1d4+2', mode: 'manual' }, { ...of(1), derivedFrom: { inventoryIndex: 0, libraryItemId: 'lib-1' } }]);
  });

  it('leave one without a link, or that is no attack, as it is', () => {
    const attacks = [typed, feature, null, 'x', { name: 'Odd', derivedFrom: null }];
    expect(attacksWithoutRow(attacks, 0)).toEqual(attacks);
    expect(attacksWithoutRow([typed], 0)[0]).toBe(typed);
  });
});

describe('the healer\'s kit and antitoxin', () => {
  it('are known by their names', () => {
    expect(['Healer\u2019s kit', "Healer's Kit (10 uses)", 'Antitoxin (vial)', 'Potion of Healing', 'constructor'].map((name) => usedGearOf({ name }))).toEqual(['healersKit', 'healersKit', 'antitoxin', null, null]);
  });

  it('gives a kit stored without charges ten uses at its first use, and keeps the ones stored', () => {
    const kit: UseRow = { name: "Healer's Kit", quantity: 1 };
    expect(gearLeft(kit)).toBe(10);
    expect(spendGear([kit], 0)).toEqual({ ok: true, inventory: [{ ...kit, charges: { max: 10, used: 1, recharge: 'none' } }], left: 9 });
    expect(spendGear([{ ...kit, charges: { max: 10, used: 9, recharge: 'none' } }], 0)).toMatchObject({ ok: true, left: 0, inventory: [{ charges: { used: 10 } }] });
  });

  it('opens the next kit of the row, and refuses an empty last one', () => {
    const empty: UseRow = { name: "Healer's Kit", quantity: 2, charges: { max: 10, used: 10, recharge: 'none' } };
    expect(spendGear([empty], 0)).toEqual({ ok: true, inventory: [{ ...empty, quantity: 1, charges: { max: 10, used: 1, recharge: 'none' } }], left: 9 });
    // The tenth use of the open one of three: the next is open at once, and both full ones count.
    const three: UseRow = { ...empty, quantity: 3, charges: { max: 10, used: 9, recharge: 'none' } };
    expect(gearLeft(three)).toBe(21);
    expect(spendGear([three], 0)).toEqual({ ok: true, inventory: [{ ...empty, quantity: 2, charges: { max: 10, used: 0, recharge: 'none' } }], left: 20 });
    expect(gearLeft({ ...empty, quantity: 3 })).toBe(20);
    expect(spendGear([{ ...empty, quantity: 1 }], 0)).toEqual({ ok: false, error: "Healer's Kit has 0 charges left" });
    expect(spendGear([{ ...empty, quantity: 0 }], 0)).toEqual({ ok: false, error: "No Healer's Kit left" });
  });

  it('drinks one vial, the row gone at none', () => {
    expect(spendGear([{ name: 'Antitoxin', quantity: 2 }], 0)).toEqual({ ok: true, inventory: [{ name: 'Antitoxin', quantity: 1 }], left: 1 });
    expect(spendGear([{ name: 'Antitoxin' }], 0)).toEqual({ ok: true, inventory: [], left: 0 });
  });

  it('makes a dying creature stable, and nobody else', () => {
    const hp = { current: 0, maximum: 20 };
    expect(healersKitOn({ hp, deathSaves: { successes: 1, failures: 2 } })).toEqual({ helps: true, deathSaves: { successes: 3, failures: 0 } });
    expect(healersKitOn({ hp })).toMatchObject({ helps: true });
    expect(healersKitOn({ hp, deathSaves: { successes: 0, failures: 3 } })).toEqual({ helps: false, why: 'dead' });
    expect(healersKitOn({ hp, exhaustionLevel: 6 })).toEqual({ helps: false, why: 'dead' });
    expect(healersKitOn({ hp, deathSaves: { successes: 3, failures: 0 } })).toEqual({ helps: false, why: 'stable' });
    expect(healersKitOn({ hp: { current: 1, maximum: 20 }, deathSaves: { successes: 0, failures: 3 } })).toEqual({ helps: false, why: 'hasHitPoints' });
    // In a form its hit points are the ones in play.
    expect(healersKitOn({ hp: { ...hp, form: { current: 5, maximum: 11 } } })).toEqual({ helps: false, why: 'hasHitPoints' });
    expect(healersKitOn({})).toEqual({ helps: false, why: 'noDeathSaves' });
    expect(healersKitOn(null)).toEqual({ helps: false, why: 'noDeathSaves' });
  });

  it('gives antitoxin\'s advantage against poison for an hour', () => {
    expect(ANTITOXIN_EFFECT).toMatchObject({ duration: { rounds: 600 }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsPoison'] }] });
  });
});

describe('attunement to a second copy', () => {
  const ring = (attuned: boolean, name = 'Ring of Protection') => ({ name, attuned });
  it('names the item a change attunes a second copy of', () => {
    expect(secondCopyAttuned([ring(true), ring(false)], [ring(true), ring(true, ' ring of  protection')])).toBe('Ring of Protection');
    expect(secondCopyAttuned([], [ring(true), ring(true)])).toBe('Ring of Protection');
    expect(secondCopyAttuned([ring(true), ring(true)], [ring(true), ring(true), ring(true)])).toBe('Ring of Protection');
  });
  it('leaves alone two held already, one swapped for the other, and different items', () => {
    expect(secondCopyAttuned([ring(true), ring(true)], [ring(true), ring(true)])).toBeNull();
    expect(secondCopyAttuned([ring(true), ring(false)], [ring(false), ring(true)])).toBeNull();
    expect(secondCopyAttuned([ring(true)], [ring(true), ring(true, 'Cloak of Protection'), ring(false)])).toBeNull();
    expect(secondCopyAttuned(undefined, null)).toBeNull();
  });
  it('tells copies by their name, and by the library item too where the rows are linked', () => {
    const linked = (libraryItemId: string, name = 'Ring of Protection') => ({ name, attuned: true, libraryItemId });
    expect(secondCopyAttuned([], [linked('a'), linked('b')])).toBeNull();
    expect(secondCopyAttuned([], [linked('a'), ring(true)])).toBeNull();
    expect(secondCopyAttuned([linked('a')], [linked('a'), linked('a', ' ring of  PROTECTION')])).toBe('Ring of Protection');
    // One library entry, two items by their names.
    expect(secondCopyAttuned([], [linked('a', 'Ioun Stone (Agility)'), linked('a', 'Ioun Stone (Strength)')])).toBeNull();
  });
});

describe('attunement past the limit', () => {
  const rows = (attuned: number) => Array.from({ length: 5 }, (_, i) => ({ name: `Ring ${i}`, attuned: i < attuned }));
  it('is more than the limit and more than before', () => {
    expect([overAttuned(rows(3), rows(4), 3), overAttuned(rows(3), rows(4), 4), overAttuned(rows(4), rows(4), 3), overAttuned(rows(4), rows(5), 3), overAttuned(rows(5), rows(4), 3)])
      .toEqual([true, false, false, true, false]);
  });
});

describe('curses a row shows', () => {
  const curse = { text: 'Kept close', bindsAttunement: true, bindsWearing: false };
  const axe = (more: object = {}) => ({ name: 'Axe', attuned: true, curse, ...more });
  const { curse: _gone, ...plain } = axe();

  it('bind while attuned: the row cannot be unattuned, emptied, renamed or dropped', () => {
    for (const after of [[axe({ attuned: false })], [axe({ quantity: 0 })], [axe({ name: 'Bessie' })], []]) expect(curseBroken([axe()], after)).toBe('Axe');
    for (const after of [[axe()], [plain], [axe({ name: ' axe' })]]) expect(curseBroken([axe()], after)).toBeNull();
    expect(curseBroken([axe({ attuned: false })], [])).toBeNull();
    expect(curseBroken([axe({ curse: { ...curse, lifted: true } })], [])).toBeNull();
  });

  it('of two rows of one item hold the cursed one, wherever it moves', () => {
    const loose = { ...plain, attuned: false };
    expect(curseBroken([loose, axe()], [axe()])).toBeNull();
    expect(curseBroken([loose, axe()], [loose])).toBe('Axe');
    expect(withStoredCurses([loose, axe()], [plain, loose], false)).toEqual([axe(), loose]);
  });

  it('go with what is split off a cursed stack, and with nothing else', () => {
    expect(withStoredCurses([axe({ quantity: 2 })], [plain, plain, { name: 'Rope', curse }], false)).toEqual([axe(), axe(), { name: 'Rope' }]);
    expect(withStoredCurses([], [{ name: 'Rope', curse }], true)).toEqual([{ name: 'Rope', curse }]);
  });

  it('lifted bind again with the player\'s next attunement', () => {
    const lifted = axe({ attuned: false, curse: { ...curse, lifted: true } });
    expect(withStoredCurses([lifted], [{ ...lifted, attuned: true }], false)).toEqual([axe()]);
    expect(withStoredCurses([lifted], [lifted], false)).toEqual([lifted]);
    // A copy of the row is no way round it.
    expect(withStoredCurses([lifted], [lifted, { ...lifted, attuned: true }], false)).toEqual([lifted, axe()]);
    expect(withStoredCurses([lifted], [lifted, lifted], false)).toEqual([lifted, lifted]);
    const kept = axe({ attuned: false, curse: { ...curse, bindsAttunement: false, bindsWearing: true, lifted: true } });
    const worn = { ...kept, equipped: true };
    expect(withStoredCurses([kept], [kept, worn], false)).toEqual([kept, { ...worn, curse: { ...curse, bindsAttunement: false, bindsWearing: true } }]);
  });
});

describe('Manuals and Tomes', () => {
  const stats = (score: number) => Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score, modifier: 0 }]));
  const reader = (score: number, more: object = {}) => ({ level: 5, stats: stats(score), hp: { current: 20, maximum: 30 }, ...more });

  it.each([
    ['Manual of Bodily Health', 'constitution'], ['Manual of Gainful Exercise', 'strength'], ['manual of quickness of action (worn)', 'dexterity'],
    ['Tome of Clear Thought', 'intelligence'], ['Tome of Leadership and Influence', 'charisma'], ['Tome of Understanding', 'wisdom'],
  ] as const)('%s is of %s', (name, ability) => { expect(abilityBookOf({ name })).toBe(ability); });

  it('raise the stored score by 2 past 20, up to the sheet\'s 30, and nothing at 30', () => {
    expect(abilityBookOf({ name: 'Spellbook' })).toBeNull();
    expect(readAbilityBook(reader(20), 'strength')).toEqual({ ok: true, score: 22, sheet: { stats: { ...stats(20), strength: { score: 22, modifier: 6 } } } });
    expect(readAbilityBook(reader(29), 'strength')).toMatchObject({ ok: true, score: 30 });
    expect(readAbilityBook(reader(30), 'strength')).toMatchObject({ ok: false });
    expect(readAbilityBook({}, 'strength')).toMatchObject({ ok: false });
  });

  it('Constitution brings the hit points of every level; none for the dead, and no current ones under an item that sets the score', () => {
    expect(readAbilityBook(reader(14), 'constitution')).toMatchObject({ sheet: { hp: { current: 25, maximum: 35 } } });
    expect(readAbilityBook(reader(14, { hp: { current: 0, maximum: 30 }, deathSaves: { successes: 0, failures: 3 } }), 'constitution')).toMatchObject({ sheet: { hp: { current: 0, maximum: 35 } } });
    expect(readAbilityBook(reader(14, { inventory: [{ name: 'Amulet of Health', equipped: true }] }), 'constitution')).toMatchObject({ sheet: { hp: { current: 20, maximum: 35 } } });
  });
});

describe('healing potions, and lights that burn down', () => {
  it('reads what a healing potion rolls: its own roll, else the SRD\'s by its name', () => {
    expect(healingPotionOf({ name: 'Potion of Superior Healing' })).toBe('8d4+8');
    expect(healingPotionOf({ name: 'Potion of Healing', useRoll: '2d4+4' })).toBe('2d4+4');
    expect(healingPotionOf({ name: 'Brown Elixir', heals: true, useRoll: '1d8' })).toBe('1d8');
    for (const row of [{ name: 'Brown Elixir', useRoll: '1d8' }, { name: 'Brown Elixir', heals: true }, { name: 'Staff of Healing', heals: true, useRoll: '1d8' }, { name: 'Potion of Climbing' }]) expect(healingPotionOf(row)).toBeNull();
  });

  it('knows a torch, a candle and a lamp by name, and no lantern or oil', () => {
    expect(['Torch', 'torches (10)', 'Candles', 'Lamp'].map((name) => burningGearOf({ name }))).toEqual(['torch', 'torch', 'candle', 'lamp']);
    for (const name of ['Hooded Lantern', 'Lamp Oil (flask)', 'Oil (flask)', 'Torch Holder']) expect(burningGearOf({ name })).toBeNull();
    expect(burningLight('candle', true, 10)).toEqual({ brightRadius: 0.5, dimRadius: 1, color: '#ffcc66', enabled: true });
  });
});

describe('what a Manual or Tome raised', () => {
  const stats = { wisdom: { score: 29, modifier: 9 } };
  it('is noted among the score\'s parts under the book\'s name, by what it raised', () => {
    const bonus = { kind: 'item', source: 'Tome of Understanding', amount: 1 };
    expect(readAbilityBook({ stats }, 'wisdom', 'Tome of Understanding')).toMatchObject({ sheet: { scoreParts: { wisdom: { base: 29, bonuses: [bonus] } } } });
    const race = { kind: 'race', source: 'Elf', amount: 2 };
    expect(readAbilityBook({ stats, scoreParts: { wisdom: { base: 27, bonuses: [race] } } }, 'wisdom', 'Tome of Understanding'))
      .toMatchObject({ sheet: { scoreParts: { wisdom: { base: 27, bonuses: [race, bonus] } } } });
  });
});
