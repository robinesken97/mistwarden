// Added for Mistwarden on 2026-12-26.
import { describe, expect, it } from 'vitest';
import { gearRows } from '../startingGear';

const read = (option: string) => gearRows(option).map((r) => (r.quantity > 1 ? `${r.quantity} ${r.name}` : r.name));

describe('a starting-equipment choice', () => {
  it.each([
    ['Shield and a holy symbol', ['Shield', 'Holy symbol']],
    ['Chain mail (if proficient)', ['Chain mail']],
    ['Light crossbow and 20 bolts', ['Light crossbow', '20 Crossbow bolts']],
    ['Leather armor, longbow, and 20 arrows', ['Leather armor', 'Longbow', '20 Arrows']],
    ['Longbow and a quiver of 20 arrows', ['Longbow', 'Quiver', '20 Arrows']],
    ["Leather armor, two daggers, and thieves' tools", ['Leather armor', '2 Dagger', "Thieves' tools"]],
    ["Leather armor, an explorer's pack, and a druidic focus", ['Leather armor', "Explorer's pack", 'Druidic focus']],
    ['Martial weapon and a shield', ['Martial weapon', 'Shield']],
    ["Explorer's pack and four javelins", ["Explorer's pack", '4 Javelin']],
    ['Two handaxes', ['2 Handaxe']],
    ['Two quarterstaves', ['2 Quarterstaff']],
    ['Two martial weapons', ['Two martial weapons']],
    ['10 torches', ['10 torches']],
    ['50 feet of hempen rope', ['Hempen rope (50 feet)']],
    ['Leather armor, longbow and 20 arrows', ['Leather armor', 'Longbow', '20 Arrows']],
    ['10 darts', ['10 Dart']],
    ['Ball and chain', ['Ball and chain']],
    ['Rope, hempen', ['Rope, hempen']],
  ])('%s', (option, rows) => {
    expect(read(option)).toEqual(rows);
  });
});

describe('a counted thing the item library names', () => {
  it.each([
    ['10 torches', ['10 Torch']],
    ['Two martial weapons', ['Two martial weapons']],
    ['3 pouches', ['3 Pouch']],
    ['5 rations', ['5 Rations']],
  ])('%s', (option, rows) => {
    expect(gearRows(option, ['Torch', 'Pouch', 'Rations']).map((r) => `${r.quantity > 1 ? `${r.quantity} ` : ''}${r.name}`)).toEqual(rows);
  });
});
