// Added for Mistwarden on 2026-12-25.
/** A companion's numbers that grow with its owner (utils/companionGrowth.ts), and numbers as a book writes them (utils/formulaText.ts). Invented creatures. */

import { grownHitPoints, grownStatBlock, growthOf, readGrowthText, unknownGrowthClasses, withoutGrowthOwner } from '../companionGrowth';
import { readFormulaText, readGrowthFormula } from '../formulaText';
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

/** A made-up beast that grows as a ranger's companion does: it adds to its printed numbers and has at least four hit points a level. */
const beast = (growth: unknown) => ({
  ac: 13, hpMax: 11, speed: '40 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, growth,
  actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }],
});
const TRAINED = 'AC + PB; hit points at least 4 x ranger level; attack bonus + PB; damage + PB';
const trained = () => beast(readGrowthText(TRAINED).growth);
const ranger = (level: number, proficiencyBonus: number, fighter = 0) => ({ classes: [{ name: 'Ranger', level }, ...(fighter ? [{ name: 'Fighter', level: fighter }] : [])], level: level + fighter, proficiencyBonus });
const bite = (toHit: number, average: number, bonus: number) => `Melee Weapon Attack: +${toHit} to hit, reach 5 ft., one target. Hit: ${average} (2d4 + ${bonus}) piercing damage.`;
const numbers = (b: ReturnType<typeof beast>) => [b.ac, b.hpMax, b.actions[0].description];

describe('a growth that adds to the printed numbers or takes the higher one', () => {
  it('reads "+" and "at least"', () => {
    expect(readGrowthText(TRAINED)).toEqual({
      growth: { ac: { add: { proficiency: true } }, hpMax: { atLeast: { class: 'ranger', times: 4 } }, attack: { add: { proficiency: true } }, damage: { add: { proficiency: true } } },
      warnings: [],
    });
    expect(readGrowthFormula('+ PB + 1')).toEqual({ add: { sum: [{ proficiency: true }, 1] } });
    expect(readGrowthFormula('At least 20')).toEqual({ atLeast: 20 });
    expect(readGrowthFormula('11 + PB')).toEqual({ sum: [11, { proficiency: true }] });
    for (const text of ['+', 'at least', '+ much', 'at least + PB', 'atleast 4']) expect(readGrowthFormula(text)).toBeNull();
  });

  it.each([
    ['level 3', ranger(3, 2), 15, 12, bite(6, 9, 4)],
    ['level 5', ranger(5, 3), 16, 20, bite(7, 10, 5)],
    ['level 9', ranger(9, 4), 17, 36, bite(8, 11, 6)],
    ['ranger 3, fighter 5', ranger(3, 3, 5), 16, 12, bite(7, 10, 5)],
  ])('%s', (_name, sheet, ac, hpMax, text) => {
    expect(numbers(grownStatBlock(trained(), sheet))).toEqual([ac, hpMax, text]);
  });

  it('adds once however often it is worked out, and follows the owner up and down', () => {
    const at3 = grownStatBlock(trained(), ranger(3, 2));
    expect(grownStatBlock(at3, ranger(3, 2))).toBe(at3);
    const at9 = grownStatBlock(at3, ranger(9, 4));
    expect(numbers(at9)).toEqual(numbers(grownStatBlock(trained(), ranger(9, 4))));
    expect(numbers(grownStatBlock(at9, ranger(3, 2)))).toEqual(numbers(at3));
    // Stored as jsonb and sent back through the stat block's validator, it grows the same.
    const stored = NpcStatBlockSchema.parse(JSON.parse(JSON.stringify(at9)));
    expect(stored.growth).toEqual((at9 as { growth: unknown }).growth);
    expect(numbers(grownStatBlock(stored as unknown as ReturnType<typeof beast>, ranger(3, 2)))).toEqual(numbers(at3));
  });

  it('keeps each entry its own number, the save DC with them', () => {
    const two = { ...beast({ attack: { add: { proficiency: true } }, saveDc: { add: { proficiency: true } } }), actions: [
      { name: 'Claw', description: '+2 to hit. DC 10 Strength saving throw.' },
      { name: 'Bite', description: '+4 to hit. DC 12 Constitution saving throw.' },
    ] };
    const grown = grownStatBlock(two, ranger(3, 2));
    expect(grown.actions.map((a) => a.description)).toEqual(['+4 to hit. DC 12 Strength saving throw.', '+6 to hit. DC 14 Constitution saving throw.']);
    expect(grownStatBlock(grown, ranger(9, 4)).actions.map((a) => a.description)).toEqual(['+6 to hit. DC 14 Strength saving throw.', '+8 to hit. DC 16 Constitution saving throw.']);
  });

  it('takes a number changed by hand as the printed one, and keeps the others of an edited text', () => {
    const at3 = grownStatBlock(trained(), ranger(3, 2));
    const edited = { ...at3, ac: 14, actions: [{ name: 'Bite', description: bite(6, 9, 4).replace('5 ft.', '10 ft.') }] };
    const at5 = grownStatBlock(edited, ranger(5, 3));
    expect(numbers(at5)).toEqual([17, 20, bite(7, 10, 5).replace('5 ft.', '10 ft.')]);
  });

  it('replaces as before without either word, and stores nothing more for it', () => {
    const replaced = grownStatBlock(beast({ ac: { proficiency: true } }), ranger(5, 3));
    expect([replaced.ac, replaced.growth]).toEqual([3, { ac: { proficiency: true } }]);
  });

  it('names the words that are no class', () => {
    const growth = { ac: { add: { class: 'rnager' } }, hpMax: { atLeast: { class: 'Ranger', times: 4 } }, attack: { sum: [{ class: '*' }, { class: 'tinker' }, { class: 'mooncaller' }] } };
    expect(unknownGrowthClasses({ growth }, ['Mooncaller'])).toEqual([['ac', 'rnager'], ['attack', 'tinker']]);
    expect(unknownGrowthClasses({}, [])).toEqual([]);
  });
});
