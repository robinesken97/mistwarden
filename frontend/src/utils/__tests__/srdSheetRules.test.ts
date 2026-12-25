// Added for Mistwarden on 2026-12-25.
/** Hit points, exhaustion, armor and rest as SRD 5.1 has them: one worked example with numbers for each rule. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { revived } from '@/components/character/useDeathActions';
import { addFeaturesWithUses, knownFeatureUses, longRestRefusal, takeRest } from '../featureUses';
import { levelUp, type LibraryClass } from '../levelUp';
import { changeHitPoints, changeHitPointsWithDeathSaves, spendHitDieAndHeal } from '../sheetMechanics';
import { fifthEditionArmorClassBreakdown, fifthEditionOtherSpeeds, fifthEditionSpeed, fifthEditionSpeedBreakdown, sheetSpeedLoad } from '../rules/fifthEdition';
import { effectiveMaxHitPoints, sheetIsDead } from '../rules/hitPoints';
import { carriedWeight } from '../rules/tableRules';
import { collectModifiers, resyncFeatures, type Effect } from '../rules/effects';
import { hpMaxBonus, hpMaxTerms } from '../rules/effects/evaluate';

type Sheet = FifthEditionCharacterData;
const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const sheet = (over: Record<string, unknown> = {}): Sheet => ({
  characterName: 'Test', class: 'Fighter', level: 10, classes: [{ name: 'Fighter', level: 10 }], race: 'Human', proficiencyBonus: 4,
  stats: { strength: score(10), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(18), charisma: score(10) },
  hp: { maximum: 40, current: 20, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 10, remaining: 4 }],
  ...over,
}) as unknown as Sheet;
const max = (s: Sheet, applied: Effect[] = [], rule?: '2014-levels' | '2024-stacking') =>
  effectiveMaxHitPoints(s.hp!.maximum, hpMaxBonus(s, collectModifiers({ sheet: s, applied }), rule));
const effect = (name: string, ...modifiers: Effect['modifiers']): Effect => ({ name, source: { kind: 'spell', name }, modifiers });
const aid = effect('Aid', { kind: 'bonus', target: 'hpMax', amount: 5 });
const stone = { name: 'Ioun Stone of Fortitude', quantity: 1, equipped: true, attuned: true, requiresAttunement: true };

describe('dead stays dead', () => {
  const dead = sheet({ hp: { maximum: 40, current: 0, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } });
  const worn = sheet({ hp: { maximum: 40, current: 9, temporary: 0 }, exhaustionLevel: 6 });

  it('knows the dead: three failures at 0 hit points, or exhaustion 6; not stale counters above 0', () => {
    expect([dead, worn].map(sheetIsDead)).toEqual([true, true]);
    expect(sheetIsDead(sheet({ deathSaves: { successes: 0, failures: 3 } }))).toBe(false);
    expect(sheetIsDead(sheet({ hp: { maximum: 40, current: 0, temporary: 0 }, deathSaves: { successes: 0, failures: 2 } }))).toBe(false);
  });

  it('refuses healing and a Hit Die; the DM may heal it back', () => {
    for (const s of [dead, worn]) {
      expect(() => changeHitPoints(s, 'heal', 5)).toThrow('dead');
      expect(() => changeHitPointsWithDeathSaves(s, 'heal', 5, {})).toThrow('dead');
      expect(() => spendHitDieAndHeal(s, 0, 5)).toThrow('dead');
    }
    const back = changeHitPointsWithDeathSaves(dead, 'heal', 5, {}, false, { type: undefined, mayRevive: true }).sheet;
    expect([back.hp?.current, back.deathSaves]).toEqual([5, { successes: 0, failures: 0 }]);
  });

  it('is not undone by a level-up: the maximum grows, the current hit points stay at 0', () => {
    const fighter: LibraryClass = { name: 'Fighter', source: 'srd', progression: { hitDie: 10, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })) } };
    const after = levelUp(dead, { cls: fighter, hp: { roll: 7 } }).sheet;
    expect(after.hp).toMatchObject({ maximum: 49, current: 0 });
    expect(levelUp({ ...dead, deathSaves: undefined }, { cls: fighter, hp: { roll: 7 } }).sheet.hp).toMatchObject({ maximum: 49, current: 9 });
  });

  it('is undone by the spells that revive, no higher than exhaustion leaves', () => {
    expect(revived(dead, 'Revivify', 'a').hp?.current).toBe(1);
    expect(revived(dead, 'True Resurrection', 'a').hp?.current).toBe(40);
    expect(revived({ ...dead, exhaustionLevel: 4 }, 'True Resurrection', 'a').hp?.current).toBe(20);
    expect(revived({ ...dead, exhaustionLevel: 4 }, 'True Resurrection', 'a', '2024-stacking').hp?.current).toBe(40);
  });
});

describe('exhaustion 4 halves the hit point maximum', () => {
  it('reads 20 for 40, after the effects, and the stored maximum comes back when it falls', () => {
    const tired = sheet({ exhaustionLevel: 4 });
    expect([max(tired), max(tired, [aid]), max({ ...tired, exhaustionLevel: 3 })]).toEqual([20, 22, 40]);
    expect(max(tired, [], '2024-stacking')).toBe(40);
    expect(hpMaxTerms(tired)).toMatchObject([{ label: 'Exhaustion 4', amount: -20 }]);
    expect(max(sheet({ exhaustionLevel: 4, hp: { maximum: 1, current: 1, temporary: 0 } }))).toBe(1);
  });

  it('is where damage counts from on a sheet stored above it: 73 with 7 temporary, 10 damage, 33', () => {
    const above = sheet({ exhaustionLevel: 4, hp: { maximum: 73, current: 73, temporary: 7 } });
    expect(changeHitPoints(above, 'damage', 10).hp).toMatchObject({ current: 33, temporary: 0, maximum: 73 });
  });

  it('is where healing and a Hit Die stop', () => {
    const tired = sheet({ exhaustionLevel: 4, hp: { maximum: 40, current: 15, temporary: 0 } });
    expect(changeHitPoints(tired, 'heal', 30).hp).toMatchObject({ current: 20, maximum: 40 });
    expect(spendHitDieAndHeal(tired, 0, 30).hp?.current).toBe(20);
    expect(changeHitPoints(tired, 'heal', 30, false, undefined, '2024-stacking').hp?.current).toBe(40);
  });
});

describe('Constitution raised by an item', () => {
  const at73 = (over: Record<string, unknown> = {}) => sheet({ hp: { maximum: 73, current: 73, temporary: 0 }, ...over });

  it('changes the maximum by the modifier\'s difference for every level: 73 becomes 83 at level 10', () => {
    expect(max(at73())).toBe(73);
    expect(max(at73({ inventory: [stone] }))).toBe(83);
    expect(hpMaxTerms(at73({ inventory: [stone] }))).toEqual([{ label: 'Constitution 16', amount: 10, kind: 'ability', key: 'constitution' }]);
    expect(max(at73({ inventory: [{ ...stone, attuned: false }] }))).toBe(73);
    // Halved with the rest of it: 83 is 41 at exhaustion 4.
    expect(max(at73({ inventory: [stone], exhaustionLevel: 4 }))).toBe(41);
  });

  it('leaves out Primal Champion, which is written into the score', () => {
    const barbarian = at73({ class: 'Barbarian', level: 20, classes: [{ name: 'Barbarian', level: 20 }], featuresAndTraits: [{ name: 'Primal Champion', description: '' }] });
    expect(max(barbarian)).toBe(73);
  });
});

describe('the encumbrance variant ignores the armor\'s Strength column', () => {
  const mail = { name: 'Chain mail', weight: 55, quantity: 1, equipped: true, armor: { kind: 'heavy', base: 16, strengthReq: 13 } };
  const feet = (strength: number, encumbrance: 'simple' | 'variant', tracks = true) => {
    const s = sheet({ baseSpeed: 30, speedMode: 'computed', inventory: [mail], stats: { strength: score(strength) } });
    return fifthEditionSpeed(s, '2014-levels', undefined, sheetSpeedLoad(s, { encumbrance }, tracks, strength)).value;
  };
  it('at Strength 10 and 12 with chain mail, 55 lb.', () => {
    expect([feet(10, 'variant'), feet(12, 'variant')]).toEqual([20, 30]);
    expect([feet(10, 'simple'), feet(12, 'simple'), feet(12, 'variant', false)]).toEqual([20, 20, 20]);
  });
});

describe('weight over the carrying capacity', () => {
  const pack = (weight: number, over: Record<string, unknown> = {}) => sheet({ baseSpeed: 30, speedMode: 'computed', inventory: [{ name: 'Statue', weight, quantity: 1 }], ...over });
  const wings = effect('Wings', { kind: 'set', target: 'speed.fly', value: 60 });
  const load = (s: Sheet, encumbrance: 'simple' | 'variant' = 'simple', tracks = true) => sheetSpeedLoad(s, { encumbrance }, tracks, 10);
  const feet = (s: Sheet, encumbrance?: 'simple' | 'variant', tracks?: boolean) => fifthEditionSpeed(s, '2014-levels', undefined, load(s, encumbrance, tracks)).value;

  it('leaves 5 feet from 151 lb. at Strength 10, a cap and no loss: 0 stays 0', () => {
    expect([feet(pack(150)), feet(pack(151)), feet(pack(151), 'variant'), feet(pack(151), 'simple', false)]).toEqual([30, 5, 5, 30]);
    expect([feet(pack(151, { exhaustionLevel: 2 })), feet(pack(151, { exhaustionLevel: 5 })), feet(pack(151, { conditions: ['grappled'] }))]).toEqual([5, 0, 0]);
    const s = pack(151);
    expect(fifthEditionSpeedBreakdown(s, undefined, undefined, load(s))?.terms.slice(-1)).toEqual([{ label: 'Over the carrying capacity', amount: -25 }]);
    expect(fifthEditionOtherSpeeds(s, undefined, collectModifiers({ applied: [wings] }), load(s)).map((o) => o.feet)).toEqual([5]);
  });

  it('counts nothing for a row used up, one for a row without a quantity', () => {
    expect(carriedWeight([{ weight: 1, quantity: 0 }, { weight: 2 }, { weight: 3, quantity: 2 }])).toBe(8);
  });
});

describe('a long rest needs at least 1 hit point at its start', () => {
  const down = sheet({
    hp: { maximum: 40, current: 0, temporary: 0 }, exhaustionLevel: 2, deathSaves: { successes: 3, failures: 0 },
    spellcasting: { slots: { 1: { total: 4, expended: 4 } } },
  });

  it('gives nothing at 0: no hit points, Hit Dice, slots or exhaustion; the DM overrules it and is told', () => {
    const rest = takeRest(down, 'long');
    expect(rest.sheet).toBe(down);
    expect(rest.refused).toMatch(/at least 1 hit point/);
    const byDm = takeRest(down, 'long', undefined, undefined, undefined, undefined, { byDm: true });
    expect(byDm.refused).toBeUndefined();
    expect(byDm.changes[0]).toMatch(/at least 1 hit point .* The DM overrules it\./);
    expect(byDm.sheet).toMatchObject({ hp: { current: 40 }, exhaustionLevel: 1, hitDice: [{ remaining: 9 }], spellcasting: { slots: { 1: { expended: 0 } } } });
  });

  it('is taken at 1, in a form with hit points left, and not by the dead; a short rest asks for none', () => {
    expect(longRestRefusal(sheet({ hp: { maximum: 40, current: 1, temporary: 0 } }))).toBeNull();
    expect(longRestRefusal(sheet({ hp: { maximum: 40, current: 0, temporary: 0, form: { current: 5, maximum: 11 } } }))).toBeNull();
    expect(longRestRefusal(sheet({ exhaustionLevel: 6 }))).toMatch(/dead/);
    expect(takeRest(down, 'short').refused).toBeUndefined();
  });

  it('heals to the maximum the rest leaves: 4 levels of exhaustion become 3, 5 become 4', () => {
    const rested = (over: Record<string, unknown>) => takeRest(sheet({ hp: { maximum: 40, current: 10, temporary: 0 }, ...over }), 'long').sheet.hp?.current;
    expect([rested({ exhaustionLevel: 4 }), rested({ exhaustionLevel: 5 }), rested({ inventory: [stone] })]).toEqual([40, 20, 50]);
  });
});

const library = (name: string, features: Record<number, string[]>): LibraryClass => ({
  name, source: 'srd', progression: { hitDie: 8, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] })) },
});

describe('Unarmored Defense from a second class', () => {
  const two = (first: string, second: string, over: Record<string, unknown> = {}) => sheet({ level: 2, classes: [{ name: first, level: 1 }, { name: second, level: 1 }], ...over });
  const ac = (s: Sheet) => fifthEditionArmorClassBreakdown(s).total;

  it('is not gained: barbarian then monk 14 (Constitution), monk then barbarian 16 (Wisdom)', () => {
    expect([ac(two('Barbarian', 'Monk')), ac(two('Monk', 'Barbarian')), ac(two('Fighter', 'Monk'))]).toEqual([14, 16, 16]);
  });

  it('gives way to a listed entry with effects of its own', () => {
    const own = effect('Unarmored Defense', { kind: 'set', target: 'ac', value: 20, ifHigher: true });
    expect(ac(two('Barbarian', 'Monk', { featuresAndTraits: [{ name: 'Unarmored Defense', description: '', effects: [own] }] }))).toBe(20);
  });

  it('is not listed again by the level-up, and the features after it keep their own origin', () => {
    const barbarian = sheet({ class: 'Barbarian', level: 1, classes: [{ name: 'Barbarian', level: 1 }], featuresAndTraits: [{ name: 'Unarmored Defense', description: '' }] });
    const monk = library('Monk', { 1: ['Unarmored Defense', 'Martial Arts'] });
    const after = levelUp(barbarian, { cls: monk, hp: 'average', feat: { name: 'Sturdy', description: '' } }).sheet;
    expect(after.featuresAndTraits).toMatchObject([
      { name: 'Unarmored Defense' }, { name: 'Martial Arts', origin: { kind: 'class', owner: 'Monk', level: 1 } }, { name: 'Sturdy', origin: { kind: 'feat' } },
    ]);
    expect(ac(after)).toBe(14);
    const fighter = levelUp(sheet({ level: 1, classes: [{ name: 'Fighter', level: 1 }] }), { cls: monk, hp: 'average' }).sheet;
    expect(fighter.featuresAndTraits).toMatchObject([{ name: 'Unarmored Defense' }, { name: 'Martial Arts' }]);
  });
});

describe('Channel Divinity by the cleric level', () => {
  const uses = (s: Sheet) => (s.featuresAndTraits as Array<{ name: string; uses?: { max: number } }>).map((f) => f.uses?.max);
  const channel = (n: number, name = 'Channel Divinity') => [{ name, description: '', uses: { max: n, used: 0, recharge: 'short' } }];
  const at = (cleric: number, other: number, max: number, name?: string) => sheet({
    level: cleric + other, classes: [...(cleric ? [{ name: 'Cleric', level: cleric }] : []), ...(other ? [{ name: 'Paladin', level: other }] : [])], featuresAndTraits: channel(max, name),
  });
  const cleric = library('Cleric', { 2: ['Channel Divinity (1/rest)'], 6: ['Second Channel'], 18: ['Channel Divinity (3/rest)'] });
  const paladin = library('Paladin', { 3: ['Channel Divinity'] });
  const up = (s: Sheet, cls: LibraryClass) => uses(levelUp(s, { cls, hp: 'average' }).sheet);

  it('is 1 at 2nd, 2 at 6th and 3 at 18th, whatever the rows are called; a paladin stays at 1', () => {
    const of = (className: string, level: number, name = 'Channel Divinity') => knownFeatureUses(name, { className, classLevel: level })?.max;
    expect([2, 5, 6, 17, 18].map((level) => of('Cleric', level))).toEqual([1, 1, 2, 2, 3]);
    expect(of('Cleric', 6, 'Channel Divinity (1/rest)')).toBe(2);
    expect([3, 20].map((level) => of('Paladin', level))).toEqual([1, 1]);
  });

  it('follows the level-up; a second class adds none; a count typed by hand stays', () => {
    expect(up(sheet({ level: 1, classes: [{ name: 'Cleric', level: 1 }] }), cleric)).toEqual([1]);
    expect(up(at(5, 0, 1), cleric)).toEqual([2, undefined]);
    expect(up(at(5, 0, 1, 'Channel Divinity (1/rest)'), cleric)[0]).toBe(2);
    expect(up(at(17, 0, 2), cleric)[0]).toBe(3);
    expect(up(at(6, 2, 2), paladin)).toEqual([2, undefined]);
    expect(up(at(5, 0, 4), cleric)[0]).toBe(4);
    expect(addFeaturesWithUses(channel(1) as never, [], { className: 'Paladin', classLevel: 5 }, { className: 'Paladin', classLevel: 6 })).toEqual(channel(1));
  });

  it('counts the same when the features are synced from the library', () => {
    const entry = { name: 'Channel Divinity (1/rest)', description: '', origin: { kind: 'class', owner: 'Cleric', level: 2 }, uses: { max: 1, used: 0, recharge: 'short' }, blocksMode: { uses: 'computed' } };
    const synced = (blocksMode: unknown) => uses(resyncFeatures(sheet({ level: 6, classes: [{ name: 'Cleric', level: 6 }], featuresAndTraits: [{ ...entry, blocksMode }] }), [], { classes: [], subclasses: [] } as never).sheet as Sheet);
    expect(synced({ uses: 'computed' })).toEqual([2]);
    expect(synced({ uses: 'manual' })).toEqual([1]);
  });
});
