// Added for Mistwarden on 2026-12-15.
/** The equipment places (fifthEdition.ts equipPlaces): a view of `equipped`, `attuned`, `hands` and `hand`, and what reads it. */
import { equipConflicts, equipPlaces, equipSlotWarnings, takeOffRows, type EquipPlaces } from '../fifthEdition';
import { deriveAttacks, type LibraryWeapon } from '../effects';

type Row = { name: string; equipped?: boolean; attuned?: boolean; requiresAttunement?: boolean; quantity?: number; hands?: 1 | 2; hand?: 'main' | 'off' | 'each'; kind?: string; [key: string]: unknown };
const on = (name: string, more: Partial<Row> = {}): Row => ({ name, equipped: true, ...more });
const pack = (name: string, more: Partial<Row> = {}): Row => ({ name, ...more });
const places = (more: Partial<EquipPlaces>): EquipPlaces => ({ armor: [], main: null, off: null, moreHeld: [], attuned: [], worn: [], ...more });

describe('equipPlaces', () => {
  const table: Array<[string, Row[], Partial<EquipPlaces>]> = [
    ['nothing equipped', [pack('Dagger'), pack('Leather')], {}],
    ['two daggers in one row, one in each hand', [on('Dagger', { quantity: 2, hand: 'each' })], { main: 0, off: 0 }],
    ['two daggers in one row without a hand are one held dagger', [on('Dagger', { quantity: 2 })], { main: 0 }],
    ['`each` with one left reads as main only', [on('Dagger', { quantity: 1, hand: 'each' })], { main: 0 }],
    ['longsword and dagger, by inventory order', [on('Longsword'), on('Dagger')], { main: 0, off: 1 }],
    ['the hands as the rows say', [on('Longsword', { hand: 'off' }), on('Dagger', { hand: 'main' })], { main: 1, off: 0 }],
    ['a row that says main wins over an earlier one that says nothing', [on('Club'), on('Mace', { hand: 'main' })], { main: 1, off: 0 }],
    ['a lone off-hand row leaves the main hand empty', [on('Dagger', { hand: 'off' })], { off: 0 }],
    ['a shield goes to the off hand first, whatever its place in the list', [on('Shield'), on('Longsword')], { main: 1, off: 0 }],
    ['a second shield takes the hand that is left', [on('Shield'), on('+1 Shield')], { main: 1, off: 0 }],
    ['a greatsword over a shield reads main and off', [on('Shield'), on('Greatsword')], { main: 1, off: 0 }],
    ['a two-handed weapon is main before an earlier one-handed one', [on('Dagger'), on('Greatsword')], { main: 1, off: 0 }],
    ['a weapon gripped in two hands is main, whatever its hand says', [on('Longsword', { hands: 2, hand: 'off' })], { main: 0 }],
    ['a two-handed `each` is main only', [on('Greatsword', { quantity: 2, hand: 'each' })], { main: 0 }],
    ['a second row with the same hand takes the free one', [on('Club', { hand: 'main' }), on('Mace', { hand: 'main' })], { main: 0, off: 1 }],
    ['a second row with the same hand is past the hands where none is free', [on('Club', { hand: 'main' }), on('Mace', { hand: 'main' }), on('Shield', { hand: 'off' })], { main: 0, off: 2, moreHeld: [1] }],
    ['three held, old data', [on('Club'), on('Dagger'), on('Handaxe')], { main: 0, off: 1, moreHeld: [2] }],
    ['two daggers in both hands and a shield', [on('Dagger', { quantity: 2, hand: 'each' }), on('Shield')], { main: 0, off: 0, moreHeld: [1] }],
    ['two armors', [on('Leather'), on('Chain Mail')], { armor: [0, 1] }],
    ['an equipped Arrows row is worn', [on('Arrows')], { worn: [0] }],
    ['`hand` on a row that takes no hand, or is not equipped, is ignored', [on('Arrows', { hand: 'main' }), pack('Dagger', { hand: 'main' })], { worn: [0] }],
    ['an attuned ring that is not equipped', [pack('Ring of Protection', { attuned: true })], { attuned: [0] }],
    ['an attuned ring that is equipped shows once', [on('Ring of Protection', { attuned: true })], { attuned: [0] }],
    ['a ring that still asks for attunement is worn', [on('Ring of Protection', { requiresAttunement: true })], { worn: [0] }],
    ['an attuned sword, held', [on('Flame Tongue (longsword)', { attuned: true })], { main: 0, attuned: [0] }],
    ['an attuned sword, not held', [pack('Flame Tongue (longsword)', { attuned: true })], { attuned: [0] }],
    ['attuned armor, worn', [on('Elven Chain', { attuned: true })], { armor: [0], attuned: [0] }],
  ];
  it.each(table)('%s', (_name, inventory, expected) => {
    expect(equipPlaces(inventory)).toEqual(places(expected));
  });

  it('reads stored data defensively', () => {
    expect(equipPlaces([null, 'Dagger', { equipped: true }, { name: 'Club', equipped: true, hand: 'left' }])).toEqual(places({ main: 3, worn: [2] }));
  });

  it('every row equipped or attuned is in a place, so it can always be taken off; only attuned held or body rows show twice', () => {
    // A small seeded generator (mulberry32), so a failure repeats.
    let seed = 20261215;
    const next = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)];
    const names = ['Dagger', 'Longsword', 'Greatsword', 'Shield', 'Leather', 'Chain Mail', 'Arrows', 'Ring of Protection', 'Longbow', 'Quarterstaff', 'Backpack', 'Flame Tongue (shortsword)'];
    for (let round = 0; round < 5000; round++) {
      const inventory: Row[] = Array.from({ length: Math.floor(next() * 7) }, () => ({
        name: pick(names), equipped: next() < 0.7, attuned: next() < 0.3, quantity: pick([undefined, 1, 2, 3]),
        hands: pick([undefined, undefined, 1, 2] as const), hand: pick([undefined, undefined, 'main', 'off', 'each'] as const),
      }));
      const at = equipPlaces(inventory);
      const held = [...new Set([at.main, at.off])].filter((i): i is number => i !== null);
      const own = [...at.armor, ...held, ...at.moreHeld, ...at.worn];
      inventory.forEach((row, i) => {
        const inUse = own.filter((x) => x === i).length;
        const asAttuned = at.attuned.filter((x) => x === i).length;
        const said = JSON.stringify({ inventory, at, i });
        if (row.equipped || row.attuned) { if (inUse + asAttuned < 1) throw new Error(`in no place: ${said}`); } else if (inUse + asAttuned > 0) throw new Error(`in a place but off: ${said}`);
        if (inUse > 1 || asAttuned > 1 || (at.worn.includes(i) && asAttuned)) throw new Error(`shown twice: ${said}`);
      });
      if (at.main !== null && at.main === at.off && inventory[at.main].hand !== 'each') throw new Error(`in both hands: ${JSON.stringify(inventory)}`);
      if (at.moreHeld.length && (at.main === null || at.off === null)) throw new Error(`past the hands with one free: ${JSON.stringify(inventory)}`);
    }
  });
});

describe('two of one row count as two hands', () => {
  const daggers = on('Dagger', { quantity: 2, hand: 'each' });
  it('with a shield: warned on both', () => {
    expect([...equipSlotWarnings([daggers, on('Shield')])]).toEqual([[0, 'Three hands in use'], [1, 'Three hands in use']]);
    expect(equipSlotWarnings([daggers]).size).toBe(0);
    expect(equipSlotWarnings([{ ...daggers, quantity: 1 }, on('Shield')]).size).toBe(0);
  });
  it('a shield put on takes the row off, as it does a two-handed weapon', () => {
    expect(equipConflicts([daggers, pack('Shield')], 1)).toEqual({ reason: 'Shield needs a free hand', takeOff: [{ index: 0, name: 'Dagger' }] });
    expect(equipConflicts([{ ...daggers, quantity: 1 }, pack('Shield')], 1)).toBeNull();
  });
  it('a row taken off keeps no hand', () => {
    expect(takeOffRows([daggers], [{ index: 0, name: 'Dagger' }])).toEqual([{ name: 'Dagger', quantity: 2, equipped: false }]);
    expect(takeOffRows([daggers], [{ index: 0, name: 'Dagger' }])[0]).not.toHaveProperty('hand');
  });
});

describe('the off-hand attack comes from the off hand', () => {
  const stats = { strength: { score: 16, modifier: 3 }, dexterity: { score: 10, modifier: 0 } };
  const attacks = (inventory: Row[], library?: Array<LibraryWeapon | null>, over: object = {}) => deriveAttacks({ stats, level: 1, inventory, ...over }, [], library).map((a) => a.name).filter((name) => name !== 'Unarmed Strike'); // the weapon rows only; every sheet also lists an Unarmed Strike
  const daggers = on('Dagger', { quantity: 2, hand: 'each' });

  it('two daggers in one row, one in each hand', () => {
    const rows = deriveAttacks({ stats, level: 1, inventory: [daggers] }, []).filter((r) => r.name !== 'Unarmed Strike');
    expect(rows.map((r) => [r.name, r.damageRoll, r.derivedFrom])).toEqual([
      ['Dagger', '1d4+3', { inventoryIndex: 0 }],
      ['Dagger (Off-hand)', '1d4', { inventoryIndex: 0, feature: 'Off-hand' }],
    ]);
    expect(attacks([{ ...daggers, quantity: 1 }])).toEqual(['Dagger']);
    expect(attacks([{ ...daggers, hand: 'main' }])).toEqual(['Dagger']);
  });
  it('a hand-typed Dagger and one from the library alike', () => {
    expect(attacks([{ ...daggers, kind: 'weapon', subtype: 'Simple melee weapon', damage: '1d4 piercing', properties: ['Finesse', 'Light', 'Thrown (range 20/60)'] }])).toEqual(['Dagger', 'Dagger (Off-hand)']);
  });
  it('two shortswords as two rows: the one in the off hand', () => {
    expect(attacks([on('Shortsword'), on('Shortsword')])).toEqual(['Shortsword', 'Shortsword', 'Shortsword (Off-hand)']);
    const swapped = deriveAttacks({ stats, level: 1, inventory: [on('Shortsword', { hand: 'off' }), on('Dagger', { hand: 'main' })] }, []);
    expect(swapped.map((r) => r.name).filter((name) => name !== 'Unarmed Strike')).toEqual(['Shortsword', 'Shortsword (Off-hand)', 'Dagger']);
    expect(attacks([on('Shortsword', { hand: 'main' }), on('Dagger')])).toEqual(['Shortsword', 'Dagger', 'Dagger (Off-hand)']);
  });
  it('none beside a longsword, whichever hand holds it', () => {
    expect(attacks([on('Longsword'), on('Dagger')])).toEqual(['Longsword', 'Dagger']);
    expect(attacks([on('Longsword', { hand: 'off' }), on('Dagger', { hand: 'main' })])).toEqual(['Longsword', 'Dagger']);
  });
  it('none with a shield in use, though both hands hold a light weapon', () => {
    expect(attacks([daggers, on('Shield')])).toEqual(['Dagger']);
  });
  it('a light weapon only the library link knows as one', () => {
    const thorn: LibraryWeapon = { id: 't', kind: 'weapon', subtype: 'Martial melee weapon', damage: '1d6 piercing', properties: ['Light'] };
    expect(attacks([on('Shortsword'), on('Thornspike')], [null, thorn])).toEqual(['Shortsword', 'Thornspike', 'Thornspike (Off-hand)']);
  });
  it('an item that still asks for attunement gives no attack and no off-hand one', () => {
    expect(attacks([on('Flame Tongue (shortsword)', { requiresAttunement: true }), on('Dagger')])).toEqual(['Dagger']);
  });
  it('past the two hands, every weapon still has its own attack', () => {
    expect(attacks([on('Shortsword'), on('Dagger'), on('Handaxe')])).toEqual(['Shortsword', 'Dagger', 'Dagger (Off-hand)', 'Handaxe']);
  });
});
