// Added for Mistwarden on 2026-12-25.
/** A companion's numbers that grow with its owner (utils/companionGrowth.ts), and numbers as a book writes them (utils/formulaText.ts). Invented creatures. */

import { grownHitPoints, grownStatBlock, growthOf, readGrowthText, unknownGrowthClasses, withoutGrowthOwner } from '../companionGrowth';
import { printedStatBlock } from '../companionPrinted';
import { applyHitPointChange } from '../rules/hitPoints';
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
    expect(grownHitPoints({ current: 2, max: 30 }, 10)).toEqual({ current: 1, max: 10, owed: { at: 1, lost: 28 } });
    expect(grownHitPoints({ current: 0, max: 10 }, 30)).toEqual({ current: 0, max: 30 });
  });

  it('heals nobody whose maximum is lowered and raised again', () => {
    const low = grownHitPoints({ current: 3, max: 20 }, 4);
    expect(low).toMatchObject({ current: 1, max: 4 });
    expect(grownHitPoints(low, 20)).toEqual({ current: 3, max: 20 });
    // Twice down, then up; and a change of its hit points in between counts from where it stands.
    expect(grownHitPoints(grownHitPoints(low, 2), 20)).toEqual({ current: 3, max: 20 });
    // Healed 3 to the lowered maximum: those 3 count, the rest is still lost.
    expect(grownHitPoints({ ...low, current: 4 }, 20)).toEqual({ current: 6, max: 20 });
    expect(grownHitPoints({ ...low, current: 0 }, 20)).toEqual({ current: 0, max: 20 });
  });

  it('nor one that was at 0 when its maximum fell, and healed there', () => {
    const down = grownHitPoints({ current: 0, max: 20, temp: 0 }, 4);
    expect(down).toMatchObject({ current: 0, max: 4 });
    expect(grownHitPoints(applyHitPointChange(down, 4), 20)).toEqual({ current: 4, max: 20, temp: 0 });
    // Lowered, hit to 0, lowered again, healed: what was lost before still counts.
    const twice = grownHitPoints(applyHitPointChange(grownHitPoints({ current: 3, max: 20, temp: 0 }, 4), -1), 2);
    expect(grownHitPoints(applyHitPointChange(twice, 2), 20)).toEqual({ current: 4, max: 20, temp: 0 });
  });

  it.each([
    ['healed a point', 1, 4],
    ['healed past the lowered maximum', 100, 6],
    ['hurt and healed again', -1, 3],
  ] as const)('keeps what is owed through damage and healing: %s', (_, delta, raised) => {
    const low = grownHitPoints({ current: 3, max: 20, temp: 0 }, 4);
    const after = delta < 0 ? applyHitPointChange(applyHitPointChange(low, delta), 1) : applyHitPointChange(low, delta);
    expect(grownHitPoints(after, 20).current).toBe(raised);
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

  it('replaces without either word, and keeps the printed number and text for when the formula goes', () => {
    const replaced = grownStatBlock(beast({ ac: { proficiency: true }, attack: { proficiency: true } }), ranger(5, 3));
    expect([replaced.ac, replaced.actions[0].description]).toEqual([3, beast({}).actions[0].description.replace('+4 to hit', '+3 to hit')]);
    const { growth: _gone, ...open } = printedStatBlock(replaced);
    expect([open.ac, open.actions]).toEqual([13, beast({}).actions]);
  });

  it('names the words that are no class', () => {
    const growth = { ac: { add: { class: 'rnager' } }, hpMax: { atLeast: { class: 'Ranger', times: 4 } }, attack: { sum: [{ class: '*' }, { class: 'tinker' }, { class: 'mooncaller' }] } };
    expect(unknownGrowthClasses({ growth }, ['Mooncaller'])).toEqual([['ac', 'rnager'], ['attack', 'tinker']]);
    expect(unknownGrowthClasses({}, [])).toEqual([]);
  });
});

/** What stays with a companion while the DM types: the editor opens the printed block and sends it, the server grows and stores it. */
describe('a companion edited while it has grown', () => {
  type Entry = { name: string; description: string };
  const PB = { add: { proficiency: true } };
  const strike = (toHit: number, bonus: number, name = 'Claw'): Entry => ({ name, description: `Melee Weapon Attack: +${toHit} to hit, reach 5 ft., one target. Hit: ${4 + bonus} (1d8 + ${bonus}) piercing damage.` });
  const pet = (actions: Entry[], growth: unknown = { attack: PB, damage: PB, saveDc: PB }) => ({ ac: 13, hpMax: 11, actions, growth });
  type Pet = ReturnType<typeof pet>;
  const texts = (b: Pet) => b.actions.map((a) => a.description);
  const stored = (b: unknown) => NpcStatBlockSchema.parse(JSON.parse(JSON.stringify({ speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, ...(b as object) }))) as unknown as Pet;
  const at = (b: Pet, level: number, pb: number) => stored(grownStatBlock(b, ranger(level, pb)));
  /** Open the editor on a stored block, change its actions, save. */
  const edit = (b: Pet, change: (actions: Entry[]) => Entry[], level = 3, pb = 2) => {
    const open = printedStatBlock(b);
    return at({ ...open, actions: change(open.actions) }, level, pb);
  };
  const typed = (from: string, to: string) => (actions: Entry[]) => actions.map((a, i) => (i ? a : { ...a, description: a.description.replace(from, to) }));

  it.each([2, 3])('keeps every number of %d attacks through a half-typed one, a level gained in between', (count) => {
    const printed = pet([strike(4, 2), strike(5, 3, 'Bite'), strike(4, 2, 'Tail')].slice(0, count));
    const half = edit(at(printed, 3, 2), typed('to hit', 'to hi'));
    expect(texts(half)[0]).toContain('+4 to hi,');
    const whole = edit(at(half, 5, 3), typed('to hi,', 'to hit,'), 5, 3);
    expect(whole).toEqual(at(printed, 5, 3));
    expect(printedStatBlock(whole)).toEqual(stored(printed));
  });

  it('keeps a line that is cut and pasted back, and a damage type retyped with a pause', () => {
    const printed = pet([strike(4, 2), strike(6, 4, 'Bite')]);
    const line = printed.actions[0].description;
    const cut = edit(at(printed, 3, 2), typed(line, ''));
    expect(texts(edit(cut, (actions) => [{ ...actions[0], description: line }, actions[1]]))).toEqual(texts(at(printed, 3, 2)));
    let b = at(printed, 3, 2);
    for (const [from, to] of [['piercing', 'pier'], ['pier damage', 'damage'], [' damage.', ' slashing damage.']]) b = edit(b, typed(from, to));
    expect(texts(b)).toEqual([strike(6, 4).description.replace('piercing', 'slashing'), strike(8, 6).description]);
  });

  it('moves, copies and deletes an entry with its own number', () => {
    const grown = at(pet([strike(4, 2), strike(6, 4, 'Bite'), strike(4, 2, 'Tail')]), 3, 2);
    expect(texts(edit(grown, ([a, b, c]) => [b, c, a]))).toEqual([strike(8, 6), strike(6, 4), strike(6, 4)].map((s) => s.description));
    expect(texts(edit(grown, ([, b]) => [b]))).toEqual([strike(8, 6).description]);
    // A copy of the token, a template, a move of the grown entries themselves: each carries its own text.
    expect(texts(at({ ...grown, actions: [grown.actions[1], grown.actions[0]] }, 9, 4))).toEqual([strike(10, 8).description, strike(8, 6).description]);
    expect(at(structuredClone(grown), 3, 2)).toEqual(grown);
  });

  it('gives two numbers that "at least" made equal back to their own', () => {
    const grown = at(pet([strike(4, 2), strike(6, 4, 'Bite')], { attack: { atLeast: 7 } }), 3, 2);
    expect(texts(grown).map((t) => /\+\d+ to hit/.exec(t)![0])).toEqual(['+7 to hit', '+7 to hit']);
    expect(edit(grown, ([, b]) => [b]).actions[0]).toMatchObject({ printed: strike(6, 4).description });
    expect(texts(printedStatBlock(edit(grown, ([a, b]) => [b, a])))).toEqual([strike(6, 4).description, strike(4, 2).description]);
  });

  it('takes a new attack as printed, its number equal to a grown one or not', () => {
    const grown = at(pet([strike(4, 2)]), 3, 2);
    expect(texts(edit(grown, (actions) => [...actions, strike(6, 4, 'Tail')]))).toEqual([strike(6, 4).description, strike(8, 6).description]);
  });

  it('adds nothing to a number the stat block does not have', () => {
    const { ac: _none, hpMax: _no, ...rest } = pet([], { ac: PB, hpMax: PB });
    expect(grownStatBlock(rest, ranger(3, 2))).toBe(rest);
    const other = { ...rest, growth: { ac: { proficiency: true }, hpMax: { atLeast: 20 } } };
    const grown = grownStatBlock(other, ranger(3, 2));
    expect(grown).toMatchObject({ ac: 2, hpMax: 20 });
    expect(printedStatBlock(grown)).not.toHaveProperty('hpMax');
  });

  it('reads a block stored with pairs of numbers, and stores it with its texts from then on', () => {
    const old = { ...pet([strike(6, 4), strike(8, 6, 'Bite')]), ac: 15, hpMax: 12, growth: {
      ac: PB, hpMax: { atLeast: { class: 'ranger', times: 4 } }, attack: PB, damage: PB,
      printed: { ac: [[15, 13]], hpMax: [[12, 11]], attack: [[6, 4], [8, 6]], damage: [[4, 2], [6, 4]] },
    } };
    const printed = { ...pet([strike(4, 2), strike(6, 4, 'Bite')]), growth: { ac: old.growth.ac, hpMax: old.growth.hpMax, attack: PB, damage: PB } };
    expect(printedStatBlock(stored(old))).toEqual(stored(printed));
    expect(at(stored(old) as Pet, 9, 4)).toEqual(at(printed as unknown as Pet, 9, 4));
  });

  it('counts a class the library does not have as 0', () => {
    expect(grownStatBlock(pet([], { ac: { add: { class: 'rnager' } }, hpMax: { atLeast: { class: 'rnager', times: 9 } } }), ranger(9, 4))).toMatchObject({ ac: 13, hpMax: 11 });
  });
});

describe('the damage that grows', () => {
  const hit = (text: string, growth: unknown = { damage: { add: { proficiency: true } } }) => grownStatBlock({ actions: [{ name: 'Sting', description: text }], growth }, ranger(3, 2)).actions[0].description;
  it.each([
    ['flat', 'Hit: 1 slashing damage.', 'Hit: 3 slashing damage.'],
    ['flat, not the dice of a save after it',
      'Hit: 1 piercing damage, and the target must make a DC 11 Constitution saving throw, taking 5 (2d4) poison damage on a failed save.',
      'Hit: 3 piercing damage, and the target must make a DC 11 Constitution saving throw, taking 5 (2d4) poison damage on a failed save.'],
    ['both hands', 'Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.', 'Hit: 9 (1d8 + 5) slashing damage, or 10 (1d10 + 5) slashing damage if used with two hands.'],
    ['both hands, with extra dice', 'Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands, plus 3 (1d6) fire damage.', 'Hit: 9 (1d8 + 5) slashing damage, or 10 (1d10 + 5) slashing damage if used with two hands, plus 3 (1d6) fire damage.'],
    ['its type said once', 'Hit: 5 (1d6 + 2) or 6 (1d8 + 2) piercing damage.', 'Hit: 7 (1d6 + 4) or 8 (1d8 + 4) piercing damage.'],
    ['written in italics', '*Hit:* 5 (1d6 + 2) piercing damage plus 7 (2d6) fire damage.', '*Hit:* 7 (1d6 + 4) piercing damage plus 7 (2d6) fire damage.'],
    ['a hit with none of its own', 'Hit: The target is grappled. It takes 5 (2d4) acid damage each turn.', 'Hit: The target is grappled. It takes 5 (2d4) acid damage each turn.'],
    ['a condition first', 'Hit: The target is knocked prone and takes 7 (2d6) bludgeoning damage.', 'Hit: The target is knocked prone and takes 9 (2d6 + 2) bludgeoning damage.'],
    ['one of two types', 'Hit: 10 (2d6 + 3) bludgeoning or piercing damage.', 'Hit: 12 (2d6 + 5) bludgeoning or piercing damage.'],
    ['no hit, a burst', 'Each creature there takes 7 (2d6) fire damage.', 'Each creature there takes 9 (2d6 + 2) fire damage.'],
  ])('%s', (_name, text, grown) => { expect(hit(text)).toBe(grown); });

  it('replaces a flat one too, and leaves the higher of both', () => {
    expect(hit('Hit: 1 slashing damage.', { damage: 4 })).toBe('Hit: 4 slashing damage.');
    expect(hit('Hit: 5 slashing damage.', { damage: { atLeast: 4 } })).toBe('Hit: 5 slashing damage.');
  });
});
