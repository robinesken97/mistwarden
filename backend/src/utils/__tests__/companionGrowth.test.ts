// Added for Mistwarden on 2026-12-25.
/** A companion's numbers that grow with its owner (utils/companionGrowth.ts), and numbers as a book writes them (utils/formulaText.ts). Invented creatures. */

import { grownHitPoints, grownStatBlock, growthOf, readGrowthText, withoutGrowthOwner } from '../companionGrowth';
import { readFormulaText } from '../formulaText';
import { NpcStatBlockSchema } from '../../validators/statBlock';

const owner = (level: number, proficiencyBonus: number) => ({ classes: [{ name: 'Ranger', level }], level, proficiencyBonus, stats: { wisdom: { score: 16, modifier: 3 } } });
const moth = (growth: unknown) => ({
  ac: 12, hpMax: 10, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, growth,
  traits: [{ name: 'Dust', description: 'Each creature there makes a DC 11 Constitution saving throw. A DC 15 check finds it.' }],
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage plus 3 (1d6) fire damage.' }],
});
const GROWTH = { ac: { sum: [11, { proficiency: true }] }, hpMax: { sum: [5, { class: 'ranger', times: 5 }] }, attack: { sum: [{ ability: 'wis' }, { proficiency: true }] }, saveDc: { sum: [8, { ability: 'wis' }, { proficiency: true }] }, damage: { proficiency: true } };

describe('a stat block that grows with its owner', () => {
  it('has the numbers of the owner\'s sheet, in its fields and in its text', () => {
    const grown = grownStatBlock(moth(GROWTH), owner(5, 3));
    expect([grown.ac, grown.hpMax]).toEqual([14, 30]);
    expect(grown.actions[0].description).toBe('Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage plus 3 (1d6) fire damage.');
    expect(grown.traits[0].description).toBe('Each creature there makes a DC 14 Constitution saving throw. A DC 15 check finds it.');
  });

  it('is the same however often it is worked out, and follows the next level', () => {
    const once = grownStatBlock(moth(GROWTH), owner(5, 3));
    expect(grownStatBlock(once, owner(5, 3))).toBe(once);
    expect(grownStatBlock(once, owner(9, 4))).toEqual(grownStatBlock(moth(GROWTH), owner(9, 4)));
  });

  it('leaves alone what it does not name, a creature that does not grow, and a growth that does not read', () => {
    const some = grownStatBlock(moth({ ac: { proficiency: true } }), owner(5, 3));
    expect([some.ac, some.hpMax, some.actions]).toEqual([3, 10, moth({}).actions]);
    for (const growth of [undefined, null, 'much', [], {}]) {
      const plain = moth(growth);
      expect(growthOf(plain)).toBeNull();
      expect(grownStatBlock(plain, owner(5, 3))).toBe(plain);
    }
    expect(() => grownStatBlock(moth({ ac: 'x', attack: { sum: 3 } }), null)).not.toThrow();
  });

  it('leaves its owner behind as it goes to another campaign, and grows on', () => {
    expect(withoutGrowthOwner(moth({ ...GROWTH, owner: 'somebody' })).growth).toEqual(GROWTH);
    const plain = moth(GROWTH);
    expect(withoutGrowthOwner(plain)).toBe(plain);
  });

  it('is stored only as formulas', () => {
    expect(NpcStatBlockSchema.safeParse(moth(GROWTH)).success).toBe(true);
    for (const growth of [{ ac: 'eleven' }, { speed: 3 }, { ac: { sum: [1] } }, { owner: 7 }]) expect(NpcStatBlockSchema.safeParse(moth(growth)).success).toBe(false);
  });

  it('keeps what a wounded companion lost, and one at 0 there', () => {
    expect(grownHitPoints({ current: 10, max: 10, temp: 0 }, 30)).toEqual({ current: 30, max: 30, temp: 0 });
    expect(grownHitPoints({ current: 4, max: 10 }, 15)).toEqual({ current: 9, max: 15 });
    expect(grownHitPoints({ current: 2, max: 30 }, 10)).toEqual({ current: 1, max: 10 });
    expect(grownHitPoints({ current: 0, max: 10 }, 30)).toEqual({ current: 0, max: 30 });
  });
});

describe('a number as a book writes it', () => {
  it.each([
    ['13', 13], ['PB', { proficiency: true }], ['your proficiency bonus', { proficiency: true }], ['11 + PB', { sum: [11, { proficiency: true }] }],
    ['5 plus five times your ranger level', { sum: [5, { class: 'ranger', times: 5 }] }], ['5 x level', { totalLevel: true, times: 5 }], ['twice your proficiency bonus', { proficiency: true, times: 2 }],
    ['8 + your Wisdom modifier + PB.', { sum: [8, { ability: 'wis' }, { proficiency: true }] }], ['the owner’s character level', { totalLevel: true }],
  ])('%s', (text, formula) => { expect(readFormulaText(text)).toEqual(formula); });

  it.each(['', 'as printed', '5 -', '1 + 2 + 3 + 4 + 5', 'half your level', 'the spell level', 'nine times your proficiency bonus', 'Wisdom', '0 x level', 'x'.repeat(500)])('is none in "%s"', (text) => { expect(readFormulaText(text)).toBeNull(); });

  it('names a companion\'s numbers in one trait, and says what does not read', () => {
    expect(readGrowthText('Armor Class 11 + PB; hit points 5 + five times your ranger level; to hit PB; save DC 8 + PB; damage PB.')).toEqual({
      growth: { ac: { sum: [11, { proficiency: true }] }, hpMax: { sum: [5, { class: 'ranger', times: 5 }] }, attack: { proficiency: true }, saveDc: { sum: [8, { proficiency: true }] }, damage: { proficiency: true } }, warnings: [],
    });
    expect(readGrowthText('AC 12 + PB; it also learns to sing')).toEqual({ growth: { ac: { sum: [12, { proficiency: true }] } }, warnings: ['"it also learns to sing" is no number that grows: kept as text'] });
    expect(readGrowthText('It gets better.').growth).toBeNull();
  });
});
