// Added for Mistwarden on 2027-01-01.
/** What a character gives the creatures it summons or commands (effects/summonBuff.ts), and that on a stat block (utils/companionGrowth.ts). Invented features and creatures. */

import { boonWords, creatureBoons } from '../effects/summonBuff';
import { magicWeaponsTrait } from '../effects/attacks';
import type { Modifier } from '../effects/model';
import { grownStatBlock, readGrowthText } from '../../companionGrowth';
import { printedStatBlock } from '../../companionPrinted';
import { effectSchema } from '../../../validators/effects';
import { NpcStatBlockSchema } from '../../../validators/statBlock';

const buff = (over: object = {}) => ({ kind: 'summonBuff', ...over }) as Modifier;
const effect = (m: Modifier, name = 'Lantern Warden') => ({ name, source: { kind: 'feature' as const, name }, modifiers: [m] });
const sheet = (...mods: Modifier[]) => ({ level: 6, proficiencyBonus: 3, classes: [{ name: 'Wizard', level: 6 }], stats: { intelligence: { score: 16, modifier: 3 } }, featuresAndTraits: mods.map((m, i) => ({ name: `Lantern Warden ${i}`, effects: [effect(m, `Lantern Warden ${i}`)] })) });
const WOLF = {
  ac: 12, hpMax: 11, hitDice: '2d8 + 2', speed: '30 ft.', creatureType: 'Medium beast', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, savingThrows: { dex: 4 },
  traits: [{ name: 'Dust', description: 'Each creature there makes a DC 11 Constitution saving throw and takes 3 (1d6) fire damage on a failed one.' }],
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }],
};

describe('what a summoner\'s features give a creature', () => {
  it('is worked out on the summoner\'s sheet, hit points by the creature\'s Hit Dice too', () => {
    const given = creatureBoons(sheet(buff({ hp: { class: 'wizard' }, hpPerHitDie: 2, toHit: 1, damage: { proficiency: true }, magical: true, saves: { ability: 'int' }, tempHp: 5 })), WOLF, 'Conjure Animals');
    expect(given).toEqual([{ name: 'Lantern Warden 0', hp: 10, toHit: 1, damage: 3, magical: true, saves: 3, tempHp: 5 }]);
    expect(boonWords(given[0])).toBe('+10 hit points, +1 to hit, +3 damage, attacks count as magical, +3 to saving throws, 5 temporary hit points');
  });

  it('is for the spells and the creature types it names alone', () => {
    const of = (over: object, spell: string | null = 'Conjure Animals') => creatureBoons(sheet(buff({ toHit: 1, ...over })), WOLF, spell).length;
    expect([of({}), of({ spells: ['conjure animals'] }), of({ spells: ['Animate Dead'] }), of({ spells: ['conjure animals'] }, null), of({ types: ['beast'] }), of({ types: ['undead'] })]).toEqual([1, 1, 0, 0, 1, 0]);
  });

  it('is nothing where it comes to nothing, and counts of an item only while it is in use', () => {
    expect(creatureBoons(sheet(buff({ hpPerHitDie: 1 })), { ...WOLF, hitDice: undefined }, null)).toEqual([]);
    const item = (equipped: boolean) => ({ inventory: [{ name: 'Warden Bell', equipped, effects: [effect(buff({ toHit: 1 }), 'Warden Bell')] }] });
    expect([creatureBoons(item(true), WOLF, null).length, creatureBoons(item(false), WOLF, null).length]).toEqual([1, 0]);
  });

  it('is stored only as what it reads', () => {
    const stored = (m: object) => effectSchema.safeParse(effect(buff(m))).success;
    expect([stored({ hp: 3 }), stored({ magical: true, spells: ['Animate Dead'] }), stored({}), stored({ types: ['undead'] }), stored({ hp: 'much' }), stored({ speed: 3 })]).toEqual([true, true, false, false, false, false]);
  });
});

describe('on its stat block', () => {
  const boons = [{ name: 'Lantern Warden', hp: 10, toHit: 1, damage: 2, magical: true as const, saves: 3 }];

  it('changes its numbers and its hits, not a save\'s damage, and is named there', () => {
    const block = grownStatBlock(WOLF, null, boons) as typeof WOLF & { growth: { boons: unknown } };
    expect([block.hpMax, block.ac, block.savingThrows]).toEqual([21, 12, { str: 4, dex: 7, con: 4, int: -1, wis: 4, cha: 1 }]);
    expect(block.actions[0].description).toBe('Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (2d4 + 4) piercing damage.');
    expect(block.traits).toEqual(WOLF.traits);
    expect(block.growth.boons).toEqual(boons);
    expect([magicWeaponsTrait(WOLF), magicWeaponsTrait(block)]).toEqual([undefined, 'Lantern Warden']);
    expect(NpcStatBlockSchema.safeParse(block).success).toBe(true);
  });

  it('is the same however often it is worked out, and gone without a trace', () => {
    const once = grownStatBlock(WOLF, null, boons);
    expect(grownStatBlock(once, null, boons)).toBe(once);
    expect(printedStatBlock(once)).toEqual(WOLF);
    expect(grownStatBlock(once, null, [])).toEqual(WOLF);
    expect(grownStatBlock(WOLF, null, [])).toBe(WOLF);
  });

  it('comes on top of what grows with the owner', () => {
    const owner = { level: 6, proficiencyBonus: 3 };
    const growing = { ...WOLF, growth: { hpMax: { totalLevel: true, times: 5 }, attack: { add: { proficiency: true } } } };
    const block = grownStatBlock(growing, owner, boons);
    expect(block.hpMax).toBe(40);
    expect(block.actions[0].description).toContain('+8 to hit');
    expect(grownStatBlock(block, owner, [])).toEqual(grownStatBlock(growing, owner));
  });
});

describe('saving throws that grow with the owner', () => {
  const owner = { level: 6, proficiencyBonus: 3 };
  const grown = (saves: object | number, over: object = {}) => (grownStatBlock({ ...WOLF, ...over, growth: { saves } }, owner) as { savingThrows: unknown }).savingThrows;

  it('are those the stat block lists, all six where it lists none', () => {
    expect(grown({ add: { proficiency: true } })).toEqual({ dex: 7 });
    expect(grown({ atLeast: 6 })).toEqual({ dex: 6 });
    expect(grown({ atLeast: 2 })).toEqual({ dex: 4 });
    expect(grown({ add: { proficiency: true } }, { savingThrows: undefined })).toEqual({ str: 4, dex: 5, con: 4, int: -1, wis: 4, cha: 1 });
  });

  it('are given back as printed, stored with the block and read in a book\'s text', () => {
    const block = { ...WOLF, growth: { saves: { add: { proficiency: true } } } };
    const once = grownStatBlock(block, owner);
    expect(printedStatBlock(once)).toEqual(block);
    expect(grownStatBlock(once, owner)).toBe(once);
    expect(NpcStatBlockSchema.safeParse(once).success).toBe(true);
    expect(readGrowthText('Saving throws + PB; save DC + PB').growth).toEqual({ saves: { add: { proficiency: true } }, saveDc: { add: { proficiency: true } } });
  });
});
