// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features: the weapons a feature names (Pact of the Blade, Thirsting Blade, Lifedrinker; Sacred Weapon), Circle
 * Spells by land, and the features switched on as states (Countercharm, Hide in Plain Sight, Empty Body, Elemental Affinity),
 * Stroke of Luck's two halves, Stillness of Mind, and the notes of Slow Fall and Blindsense. Each once where it applies and
 * once where it does not.
 */
import { collectModifiers, deriveAttacks, stateEffect, SRD_FEATURES, switchableStates, type Effect } from '../effects';
import { auraGrantEffect } from '../effects/aura';
import { attacksPerActionOf, countsForWeapon, markedWeapons, modsForWeapon } from '../effects/attacks';
import { pickChoice, sheetChoices, unpickChoice } from '../effects/choices';
import { dieChoices, dieCostAfter } from '../effects/dice';
import { featureAuras, featureNotes, rollReasons, sheetTags, statTerms } from '../effects/evaluate';
import { featureHealOf, healSpent } from '../effects/heal';
import { defensesAgainst, hitAfterDefenses, weaponHitTraits } from '../effects/res';
import { statesOn } from '../effects/states';
import { countsAsPrepared, readDamageRider, srdRider } from '../fifthEdition';
import { effectSchema } from '../../../validators/effects';
import { featureMappingSchema } from '../../../validators/featureMappings';
import { fifthEditionCharacterDataSchema } from '../../../validators/game-systems/fifthEdition.schema';

type Extra = Record<string, unknown>;
const s = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (name: string, level: number, extra: Extra = {}) => ({
  class: name, level, classes: [{ name, level }], proficiencyBonus: 4, hp: { current: 30, maximum: 30, temporary: 0 },
  stats: { strength: s(14), dexterity: s(16), constitution: s(12), intelligence: s(10), wisdom: s(14), charisma: s(18) }, ...extra,
});
const listed = (...names: string[]) => names.map((name) => ({ name, description: '' }));
const mods = (data: unknown, ...applied: Effect[]) => collectModifiers({ sheet: data, applied });
const rows = (data: unknown, ...applied: Effect[]) => Object.fromEntries(deriveAttacks(data, mods(data, ...applied)).map((a) => [a.name, a]));
const stateOf = (data: unknown, key: string) => switchableStates(data).find((x) => x.key === key)!.effect;
const taken = (data: unknown, type: 'fire' | 'force' | 'cold', ...applied: Effect[]) => hitAfterDefenses([{ amount: 10, type }], true, defensesAgainst([], mods(data, ...applied))).amount;

describe('the pact weapon', () => {
  const FEATURES = listed('Pact of the Blade', 'Thirsting Blade', 'Lifedrinker');
  const warlock = (marks: Record<string, Extra> = {}, features = FEATURES) => sheet('Warlock', 12, {
    featuresAndTraits: features, inventory: ['Longsword', 'Mace', 'Shortbow'].map((name) => ({ name, equipped: true, ...marks[name] })),
  });
  const magical = (a: { name: string; properties: string[] }) => weaponHitTraits(a.name, a.properties).magical;

  it('alone attacks twice and counts as magical, once marked', () => {
    const { Longsword, Mace, Shortbow } = rows(warlock({ Mace: { pactWeapon: true } }));
    expect(Mace.attacksPerAction).toEqual({ count: 2, from: 'Thirsting Blade' });
    expect(magical(Mace)).toBe(true);
    for (const other of [Longsword, Shortbow]) {
      expect(other.attacksPerAction).toBeUndefined();
      expect(magical(other)).toBe(false);
    }
  });

  it('without a mark everything stays: two attacks with any weapon, none magical', () => {
    for (const a of Object.values(rows(warlock()))) expect([a.name, a.attacksPerAction?.count, magical(a)]).toEqual([a.name, 2, false]);
  });

  it('is a melee weapon: the mark on a bow says nothing', () => {
    const data = warlock({ Shortbow: { pactWeapon: true } });
    expect(markedWeapons(data)).toEqual({});
    expect(rows(data).Longsword.attacksPerAction?.count).toBe(2);
  });

  it('its warlock is proficient with it, and with no other for it', () => {
    const data = warlock({ Longsword: { pactWeapon: true } });
    const bonus = (feature: typeof data) => Object.fromEntries(deriveAttacks(feature, mods(feature), undefined, { proficient: () => false }).map((a) => [a.name, a.attackBonus]));
    expect(bonus(data)).toMatchObject({ Longsword: 6, Mace: 2 });
    expect(bonus(warlock({ Longsword: { pactWeapon: true } }, listed('Thirsting Blade')))).toMatchObject({ Longsword: 2 });
  });

  it('Lifedrinker is for it alone, on a copy of the sheet from before the mark too', () => {
    const rider = srdRider('Lifedrinker', { bonus: { ability: 'cha', min: 1 }, type: 'necrotic' });
    expect(rider.onWeapon).toBe('pactWeapon');
    expect(readDamageRider(rider)).toEqual(rider);
    const marks = markedWeapons(warlock({ Mace: { pactWeapon: true } }));
    expect([0, 1, undefined].map((i) => countsForWeapon(rider.onWeapon, i, marks))).toEqual([false, true, false]);
    expect([0, 1, undefined].map((i) => countsForWeapon(rider.onWeapon, i, {}))).toEqual([true, true, true]);
  });

  it('Extra Attack still counts for every weapon beside it', () => {
    const data = { ...warlock({ Mace: { pactWeapon: true } }), classes: [{ name: 'Warlock', level: 12 }, { name: 'Fighter', level: 5 }] };
    expect(attacksPerActionOf(modsForWeapon(mods(data), data, 0), data)?.count).toBe(2);
  });

  it('the mark is stored with the sheet', () => {
    const inventory = [{ name: 'Mace', equipped: true, pactWeapon: true, sacredWeapon: true }];
    expect(fifthEditionCharacterDataSchema.shape.inventory.parse(inventory)).toEqual(inventory);
    expect(fifthEditionCharacterDataSchema.shape.inventory.safeParse([{ name: 'Mace', pactWeapon: 'yes' }]).success).toBe(false);
  });
});

describe('Sacred Weapon', () => {
  const paladin = (mark?: string) => sheet('Paladin', 6, {
    classes: [{ name: 'Paladin', level: 6, subclass: 'Oath of Devotion' }],
    inventory: ['Mace', 'Longsword'].map((name) => ({ name, equipped: true, ...(name === mark && { sacredWeapon: true }) })),
  });
  const bonusOf = (data: unknown, name: string, on: Effect[]) => rows(data, ...on)[name].toHit.terms.find((t) => t.label === 'Sacred Weapon')?.amount;

  it('adds Charisma to the marked weapon alone, which is magical meanwhile', () => {
    const data = paladin('Mace');
    const on = [stateOf(data, 'sacred-weapon')];
    expect([bonusOf(data, 'Mace', on), bonusOf(data, 'Longsword', on), bonusOf(data, 'Unarmed Strike', on)]).toEqual([4, undefined, undefined]);
    expect(rows(data, ...on).Mace.properties).toContain('magical (Sacred Weapon)');
    expect(rows(data, ...on).Longsword.properties.join()).not.toMatch(/magical/);
    expect(rows(data).Mace.properties.join()).not.toMatch(/magical/);
  });

  it('without a mark as before: every weapon attack, none magical', () => {
    const data = paladin();
    const on = [stateOf(data, 'sacred-weapon')];
    expect([bonusOf(data, 'Mace', on), bonusOf(data, 'Longsword', on)]).toEqual([4, 4]);
    expect(rows(data, ...on).Mace.properties.join()).not.toMatch(/magical/);
  });
});

describe('Circle Spells (Circle of the Land)', () => {
  const FEATURE = 'subclass:circle of the land:circle spells';
  const druid = (level: number, extra: Extra = {}) => sheet('Druid', level, {
    classes: [{ name: 'Druid', level, subclass: 'Circle of the Land' }], featuresAndTraits: listed('Circle Spells'),
    spellcasting: { ability: 'Wisdom', cantrips: [], spells: [{ name: 'Moonbeam', level: 2, prepared: true, ritual: false, concentration: true }] }, ...extra,
  });
  const names = (data: unknown) => ((data as { spellcasting: { spells: Array<{ name: string }> } }).spellcasting.spells).map((x) => x.name);
  const picked = (level: number, option: string, extra: Extra = {}) => {
    const done = pickChoice(druid(level, extra), [], { feature: FEATURE, option });
    if (!done.ok) throw new Error(done.error);
    return done.sheet;
  };

  it('the land chosen gives its spells up to the druid level, always prepared', () => {
    const data = picked(5, 'Coast');
    expect(names(data)).toEqual(['Moonbeam', 'Mirror Image', 'Misty Step', 'Water Breathing', 'Water Walk']);
    expect((data as unknown as { spellcasting: { spells: unknown[] } }).spellcasting.spells[3]).toMatchObject({ level: 3, alwaysPrepared: true, class: 'Druid', fromChoice: { feature: FEATURE, option: 'coast' } });
    expect((data.featuresAndTraits as Array<{ name: string }>)[0].name).toBe('Circle Spells (Coast)');
  });

  const land = (data: unknown, option: string) => { const done = pickChoice(data, [], { feature: FEATURE, option }); if (!done.ok) throw new Error(done.error); return done.sheet; };
  const back = (data: unknown, option: string) => { const done = unpickChoice(data, [], { feature: FEATURE, option }); if (!done.ok) throw new Error(done.error); return done.sheet; };
  const spellsOf = (data: unknown) => (data as { spellcasting: { spells: Extra[] } }).spellcasting.spells;
  const row = (name: string, extra: Extra = {}) => ({ name, level: 2, prepared: true, ritual: false, concentration: true, ...extra });

  it('a spell already on the druid\'s list is always prepared there, off the count, and another land takes back only that', () => {
    const before = druid(3, { spellcasting: { ability: 'Wisdom', cantrips: [], spells: [row('Barkskin'), row('Moonbeam')] } });
    const forest = land(before, 'Forest');
    expect(names(forest)).toEqual(['Barkskin', 'Moonbeam', 'Spider Climb']);
    expect(spellsOf(forest)[0]).toEqual(row('Barkskin', { alwaysPrepared: true, alwaysFrom: { feature: FEATURE, option: 'forest' } }));
    expect(spellsOf(forest).filter((s) => countsAsPrepared(s as never)).map((s) => s.name)).toEqual(['Moonbeam']);
    expect(fifthEditionCharacterDataSchema.pick({ spellcasting: true }).parse({ spellcasting: forest.spellcasting }).spellcasting!.spells![0]).toHaveProperty('alwaysFrom.option', 'forest');
    const desert = land(back(forest, 'Forest'), 'Desert');
    expect(spellsOf(desert)[0]).toEqual(row('Barkskin'));
    expect(names(desert)).toEqual(['Barkskin', 'Moonbeam', 'Blur', 'Silence']);
  });

  it('one always prepared by hand keeps that as the land goes', () => {
    const own = row('Barkskin', { alwaysPrepared: true });
    expect(spellsOf(back(land(druid(3, { spellcasting: { cantrips: [], spells: [own] } }), 'Forest'), 'Forest'))).toEqual([own]);
  });

  it('a spell only another class has comes as the druid\'s own row beside it, and never as two', () => {
    const both = (spells: Extra[], named = 'Wizard') => sheet('Druid', 10, {
      classes: [{ name: 'Wizard', level: 5 }, { name: 'Druid', level: 5, subclass: 'Circle of the Land' }], featuresAndTraits: listed('Circle Spells'),
      spellcasting: { class: named, ability: 'Intelligence', cantrips: [], spells },
    });
    const haste = (data: unknown) => spellsOf(land(data, 'Grassland')).filter((s) => s.name === 'Haste').map((s) => [s.class, s.alwaysPrepared]);
    expect(haste(both([row('Haste', { level: 3, class: 'Wizard' })]))).toEqual([['Wizard', undefined], ['Druid', true]]);
    expect(haste(both([row('Haste', { level: 3, class: 'Wizard' }), row('Haste', { level: 3, class: 'Druid' })]))).toEqual([['Wizard', undefined], ['Druid', true]]);
    // A row that names no class is of the class the sheet names; a feat's, with an ability of its own, is no class's.
    expect(haste(both([row('Haste', { level: 3 })]))).toEqual([[undefined, undefined], ['Druid', true]]);
    expect(haste(both([row('Haste', { level: 3 })], 'Druid'))).toEqual([[undefined, true]]);
    expect(haste(both([row('Haste', { level: 3, ability: 'cha' })], 'Druid'))).toEqual([[undefined, undefined], ['Druid', true]]);
  });

  it('another land gives others, and taking the land back takes only its rows', () => {
    expect(names(picked(3, 'Desert'))).toEqual(['Moonbeam', 'Blur', 'Silence']);
    const own = { spellcasting: { ability: 'Wisdom', cantrips: [], spells: [{ name: 'Barkskin', level: 2, prepared: true, ritual: false, concentration: true }] } };
    const forest = picked(3, 'Forest', own);
    expect(names(forest)).toEqual(['Barkskin', 'Spider Climb']);
    expect(names(back(forest, 'Forest'))).toEqual(['Barkskin']);
  });

  it('is no choice below 3rd level or for another circle, and a second land is past the count', () => {
    const offered = (data: unknown) => sheetChoices(data, []).some((c) => c.feature === FEATURE);
    expect([offered(druid(2)), offered(druid(3)), offered({ ...druid(9), classes: [{ name: 'Druid', level: 9, subclass: 'Test Circle' }] })]).toEqual([false, true, false]);
    expect(pickChoice(picked(3, 'Coast'), [], { feature: FEATURE, option: 'Swamp' })).toMatchObject({ ok: true, view: { over: 1 } });
  });

  it('has the seven lands of the SRD with two spells at each of the four levels', () => {
    const groups = SRD_FEATURES[FEATURE].alwaysSpells!;
    expect(groups).toHaveLength(28);
    for (const g of groups) expect([g.spells.length, g.spellLevel]).toEqual([2, (g.level + 1) / 2]);
    expect(featureMappingSchema.parse(SRD_FEATURES[FEATURE])).toEqual(SRD_FEATURES[FEATURE]);
  });
});

describe('Countercharm', () => {
  const bard = (level = 6, extra: Extra = {}) => sheet('Bard', level, extra);
  const on = stateOf(bard(), 'countercharm');
  const grant = () => { const [aura] = featureAuras(mods(bard(), on), bard()); return { aura, effect: { name: 'Countercharm', source: { kind: 'area', name: 'Countercharm' }, modifiers: auraGrantEffect(aura.grants!, bard()).modifiers } as Effect }; };

  it('is an aura of 30 feet while the performance lasts, to the end of the bard\'s next turn', () => {
    expect(on).toMatchObject({ duration: { rounds: 2 }, hooks: [{ at: 'turnEnd', of: 'target', action: { end: true } }] });
    expect(effectSchema.parse(on)).toEqual(on);
    expect(grant().aura).toMatchObject({ feet: 30, reach: 'allies' });
    expect(featureAuras(mods(bard()), bard())).toEqual([]);
    expect(switchableStates(bard(5))).toEqual([]);
  });

  it('gives advantage against being charmed or frightened, and on no other save', () => {
    const ally = sheet('Fighter', 3);
    const against = (tag: 'vsCharmed' | 'vsFrightened' | 'vsPoisoned') => rollReasons({ kind: 'save', ability: 'wis' }, mods(ally, grant().effect), { vsCharmed: false, vsFrightened: false, vsPoisoned: false, ...sheetTags(ally), [tag]: true });
    expect(against('vsCharmed')).toEqual([{ label: 'Countercharm', effect: 'adv' }]);
    expect(against('vsFrightened')).toEqual([{ label: 'Countercharm', effect: 'adv' }]);
    expect(against('vsPoisoned')).toEqual([]);
  });

  it('does nothing for who cannot hear it, by the sheet or by an effect', () => {
    const rolls = (data: unknown, ...more: Effect[]) => mods(data, grant().effect, ...more).filter(({ modifier: m }) => m.kind === 'roll');
    const deafening: Effect = { name: 'Test Din', source: { kind: 'manual', name: 'Test Din' }, modifiers: [{ kind: 'condition', condition: 'deafened' }] };
    expect(rolls(undefined)).toHaveLength(2);
    expect(rolls(sheet('Fighter', 3, { conditions: ['Deafened'] }))).toEqual([]);
    expect(rolls(undefined, deafening)).toEqual([]);
    // No tag is left for a reader that does not know it.
    expect(JSON.stringify(rolls(undefined))).not.toContain('hears');
  });

  it('is off while the bard is incapacitated or silenced', () => {
    const states = (data: unknown, ...more: Effect[]) => [...statesOn({ sheet: data, applied: [on, ...more] })];
    const silence: Effect = { name: 'Silence', source: { kind: 'spell', name: 'Silence' }, modifiers: [] };
    expect(states(bard())).toEqual(['countercharm']);
    for (const c of ['Stunned', 'incapacitated', 'Unconscious']) expect(states(bard(6, { conditions: [c] }))).toEqual([]);
    expect(states(bard(6, { conditions: ['Prone'] }))).toEqual(['countercharm']);
    expect(states(bard(), silence)).toEqual([]);
  });
});

describe('the other states', () => {
  it('Hide in Plain Sight: +10 to Stealth while camouflaged, and its text says what ends it', () => {
    const ranger = sheet('Ranger', 10);
    const on = stateOf(ranger, 'hide-in-plain-sight');
    const stealth = (...applied: Effect[]) => statTerms(['skill.stealth'], mods(ranger, ...applied), ranger).map((t) => t.amount);
    expect([stealth(), stealth(on)]).toEqual([[], [10]]);
    expect(on.hooks).toEqual([{ at: 'turnStart', of: 'target', action: { prompt: expect.stringMatching(/move, an action or a reaction/) } }]);
    expect(switchableStates(sheet('Ranger', 9))).toEqual([]);
  });

  it('Empty Body: invisible and resistant to all but force, for a minute, for 4 ki', () => {
    const monk = sheet('Monk', 18);
    const on = stateOf(monk, 'empty-body');
    expect(on).toMatchObject({ modifiers: [{ kind: 'condition', condition: 'invisible' }], duration: { rounds: 10 } });
    expect([taken(monk, 'fire', on), taken(monk, 'force', on), taken(monk, 'fire')]).toEqual([5, 10, 10]);
    // By name on the sheet, as before, and not twice.
    expect(taken({ ...monk, activeEffects: [{ id: 'e', name: 'Empty Body' }] }, 'fire')).toBe(5);
    expect(SRD_FEATURES['class:monk:empty body'].cost).toEqual({ from: ['Ki', 'Ki Points'], amount: 4 });
  });

  it('Elemental Affinity: resistance to the ancestry\'s type while bought, and none without an ancestry', () => {
    const sorcerer = (...names: string[]) => sheet('Sorcerer', 6, { featuresAndTraits: listed('Elemental Affinity', ...names) });
    const red = sorcerer('Dragon Ancestor (Red)');
    const on = stateOf(red, 'elemental-affinity');
    expect(on.duration).toEqual({ rounds: 600 });
    expect([taken(red, 'fire', on), taken(red, 'cold', on), taken(red, 'fire')]).toEqual([5, 10, 10]);
    expect(taken(sorcerer(), 'fire', on)).toBe(10);
  });

  it('a state without the new fields is switched on as before', () => {
    expect(stateEffect({ name: 'A', source: { kind: 'feature', name: 'A' }, modifiers: [], state: { key: 'a', duration: { rounds: 3 } } })).toEqual({
      name: 'A', source: { kind: 'feature', name: 'A' }, modifiers: [], duration: { rounds: 3 }, inState: { key: 'a' },
    });
  });

  it('one that gives temporary hit points as it is switched on brings them, not those that wait for a rest', () => {
    const temp = { kind: 'tempHp' as const, amount: 5, stays: true as const };
    const on = stateEffect({ name: 'A', source: { kind: 'feature', name: 'A' }, modifiers: [temp, { kind: 'tempHp', amount: 9, on: 'rest' }, { kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['state:a'] }], state: { key: 'a', duration: { rounds: 1 } } });
    expect(on?.modifiers).toEqual([temp]);
  });
});

describe('Stroke of Luck', () => {
  const rogue = (die: Extra, used = 0) => sheet('Rogue', 20, { featuresAndTraits: [{ name: 'Stroke of Luck', description: '', uses: { max: 1, used, recharge: 'short' }, die }] });
  const set20 = { do: 'set20', on: ['check'], whose: 'own' };
  const does = (data: unknown, kind: string) => dieChoices(data, kind).map((c) => [c.action.do, c.problem !== undefined]);

  it.each([['as the SRD block has it now', { ...set20, or: { do: 'hit', on: ['attack'], whose: 'own' } }], ['on a sheet from before', set20]])('makes a miss a hit or a check a 20, %s', (_name, die) => {
    expect([does(rogue(die), 'check'), does(rogue(die), 'attack'), does(rogue(die), 'save')]).toEqual([[['set20', false]], [['hit', false]], []]);
  });

  it('has one use for both', () => {
    const data = rogue(set20);
    const spent = dieCostAfter((data as unknown as { featuresAndTraits: never[] }).featuresAndTraits, 0, data);
    const after = { ...data, featuresAndTraits: (spent as { features: unknown[] }).features };
    expect([does(after, 'check'), does(after, 'attack')]).toEqual([[['set20', true]], [['hit', true]]]);
  });

  it('another feature that counts a d20 as 20 turns no miss', () => {
    expect(does(sheet('Rogue', 20, { featuresAndTraits: [{ name: 'Test Twenty', description: '', die: set20 }] }), 'attack')).toEqual([]);
  });
});

describe('Stillness of Mind, Slow Fall and Blindsense', () => {
  it('Stillness of Mind ends a condition for its action alone', () => {
    const monk = sheet('Monk', 7, { featuresAndTraits: listed('Stillness of Mind') });
    const [entry] = listed('Stillness of Mind');
    const heal = featureHealOf(monk, entry)!;
    expect(heal).toMatchObject({ to: 'self', action: 'action', cure: ['charmed', 'frightened'] });
    expect(healSpent([entry], 0, heal, 0, monk)).toEqual({ features: [entry] });
    expect(featureHealOf(sheet('Monk', 6, { featuresAndTraits: listed('Stillness of Mind') }), entry)).toBeUndefined();
  });

  it('says the note of a listed entry', () => {
    const entry = { name: 'Test Gift', note: { text: 'The treats are given by hand' } };
    expect(featureNotes(sheet('Monk', 3, { featuresAndTraits: [entry] }))).toEqual([{ name: 'Test Gift', text: 'The treats are given by hand' }]);
  });

  it('the notes say their numbers, from the level each comes at', () => {
    expect(featureNotes(sheet('Monk', 7))).toEqual([{ name: 'Slow Fall', text: 'Reaction when you fall: 35 less falling damage' }]);
    expect(featureNotes(sheet('Rogue', 14))).toEqual([{ name: 'Blindsense', text: 'While you can hear, you know where any hidden or invisible creature within 10 feet is' }]);
    expect([featureNotes(sheet('Monk', 3)), featureNotes(sheet('Rogue', 13)), featureNotes(undefined)]).toEqual([[], [], []]);
  });
});
