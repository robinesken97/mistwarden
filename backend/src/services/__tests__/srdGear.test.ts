// Added for Mistwarden on 2027-01-02.
/**
 * The SRD's adventuring gear, packs and tools as the item seed reads them out
 * of Open5e's sections (services/srdGear.ts), on the sections themselves
 * (fixtures/open5eSrdGear.json).
 */

import { readSrdGear } from '../srdGear';
import { GEAR_LIGHTS, PACK_CONTENTS, packContentsOf, thrownFlaskOf, isBasicPoison } from '../../utils/rules/gearRules';
import { ammoKindOf, burningGearOf, gearLeft, usedGearOf } from '../../utils/rules/itemUse';
import { containerCapacityOf } from '../../utils/rules/tableRules';
import fixture from './fixtures/open5eSrdGear.json';

const items = readSrdGear(fixture.sections);
const item = (name: string) => items.find((i) => i.name === name)!;
const desc = (slug: string) => fixture.sections.find((s) => s.slug === slug)!.desc;

it('reads every row of the two tables once, and the seven packs', () => {
  expect(items).toHaveLength(140);
  expect(new Set(items.map((i) => i.name)).size).toBe(140);
  expect(items.filter((i) => i.kind === 'tool')).toHaveLength(35);
  expect(items.filter((i) => i.subtype === 'Equipment pack')).toHaveLength(7);
  for (const i of items) expect([i.name, i.costCp, i.gameSystem]).toEqual([i.name, expect.any(Number), 'FIFTH_EDITION']);
  // A proficiency, not an item.
  expect(items.some((i) => /vehicle/i.test(i.name))).toBe(false);
});

it('has the price, the weight and the text of an item', () => {
  expect(item('Torch')).toMatchObject({ kind: 'gear', costCp: 1, weightLb: 1, description: expect.stringMatching(/^A torch burns for 1 hour/) });
  expect(item('Rope, hempen (50 feet)')).toMatchObject({ costCp: 100, weightLb: 10, description: expect.stringMatching(/^Rope, whether made of hemp or silk/) });
  expect(item('Mirror, steel')).toMatchObject({ weightLb: 0.5, description: '' });
  expect(item("Scales, merchant's").description).toMatch(/^A scale includes/);
  expect(item('Chest').description).toBe('Capacity: 12 cubic feet/300 pounds of gear.');
});

it('puts a row set in under a group in it, and the next one not', () => {
  const groupOf = (name: string) => item(name).subtype ?? null;
  expect(['Crossbow bolts (20)', 'Antitoxin (vial)', 'Wand', 'Backpack', 'Yew wand', 'Fishing tackle', 'Reliquary', 'Holy water (flask)'].map(groupOf))
    .toEqual(['Ammunition', null, 'Arcane focus', null, 'Druidic Focus', null, 'Holy Symbol', null]);
  expect(["Woodcarver's tools", 'Disguise kit', 'Playing card set', 'Herbalism kit', 'Horn', 'Viol', "Navigator's tools"].map(groupOf))
    .toEqual(["Artisan's tools", null, 'Gaming set', null, 'Musical instrument', 'Musical instrument', null]);
  expect(item('Orb').description).toMatch(/^An arcane focus/);
});

it('sets right what the text misprints or leaves out', () => {
  expect(item('Component pouch').description).toMatch(/^A component pouch/);
  expect(item('Fishing tackle').description).toMatch(/^This kit includes/);
  expect([item('Lantern, bullseye').weightLb, item('Reliquary').weightLb]).toEqual([2, 2]);
  expect(['Basket', 'Pot, iron', 'Pouch'].map((n) => [item(n).costCp, item(n).weightLb])).toEqual([[40, 2], [200, 10], [50, 1]]);
});

it('lists what is in a pack, one thing a line, at the weight of those', () => {
  expect(item("Explorer's pack")).toMatchObject({ costCp: 1000, weightLb: 59 });
  expect(item("Explorer's pack").description).toBe([
    'What is in it:', '', '- Backpack', '- Bedroll', '- Mess kit', '- Tinderbox', '- 10 × Torch', '- 10 × Rations (1 day)', '- Waterskin', '- Rope, hempen (50 feet), strapped to the side',
  ].join('\n'));
});

it("has as many things in each pack as the SRD's text, each under the library's name where it has one", () => {
  const unlisted = ['String (10 feet)', 'Alms box', 'Block of incense', 'Censer', 'Vestments', 'Little bag of sand', 'Small knife'];
  const packs = [...desc('equipment-packs').matchAll(/^\*\*(.+? Pack) \(.+?\)\.\*\* Includes (.+)$/gm)];
  expect(packs).toHaveLength(Object.keys(PACK_CONTENTS).length);
  for (const [, name, text] of packs) {
    const contents = packContentsOf(name)!;
    const [inside, side] = text.split('. The pack also has ');
    // "10 feet of string" and "a bag of 1,000 ball bearings" are one each.
    const counts = inside.replace(/^a |, and /g, ', ').split(', ').filter(Boolean).map((thing) => (/feet of/.test(thing) ? 1 : Number(/^\d+/.exec(thing)?.[0] ?? 1)));
    expect([name, contents.filter((c) => !c.outside).map((c) => c.quantity)]).toEqual([name, counts]);
    expect(contents.some((c) => c.outside)).toBe(!!side);
    for (const c of contents) expect([c.name, !!item(c.name)]).toEqual([c.name, !unlisted.includes(c.name)]);
  }
});

it('goes by the names the rules know its uses by', () => {
  const row = (name: string) => ({ ...item(name), subtype: item(name).subtype ?? undefined, quantity: 1 }) as never;
  expect(['Candle', 'Torch', 'Lamp'].map((n) => burningGearOf(row(n)))).toEqual(['candle', 'torch', 'lamp']);
  expect(Object.keys(GEAR_LIGHTS)).toHaveLength(5);
  expect(['Lantern, hooded', "Healer's kit", 'Antitoxin (vial)', 'Hunting trap', "Climber's kit", 'Manacles', 'Chain (10 feet)', 'Rope, silk (50 feet)', 'Poison, basic (vial)'].map((n) => usedGearOf(row(n))))
    .toEqual(['hoodedLantern', 'healersKit', 'antitoxin', 'huntingTrap', 'climbersKit', 'manacles', 'chain', 'rope', 'poison']);
  expect(gearLeft(row("Healer's kit"))).toBe(10);
  expect(['Acid (vial)', "Alchemist's fire (flask)", 'Holy water (flask)', 'Oil (flask)'].map(thrownFlaskOf)).toEqual(['acid', 'alchemistsFire', 'holyWater', 'oil']);
  expect(isBasicPoison('Poison, basic (vial)')).toBe(true);
  expect(['Arrows (20)', 'Crossbow bolts (20)', 'Sling bullets (20)', 'Blowgun needles (50)'].map((n) => ammoKindOf(row(n)))).toEqual(['arrow', 'bolt', 'bullet', 'needle']);
  expect(['Backpack', 'Basket', 'Chest', 'Pouch', 'Sack'].map(containerCapacityOf)).toEqual([30, 40, 300, 6, 30]);
});

it('gives nothing of a section that is not there', () => {
  expect(readSrdGear([])).toEqual([]);
  expect(readSrdGear([{ slug: 'adventuring-gear', name: '', document__slug: 'wotc-srd', desc: 'Moved.' }])).toEqual([]);
});
