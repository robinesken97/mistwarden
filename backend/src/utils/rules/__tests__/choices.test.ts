// Added for Mistwarden on 2026-12-18.
/**
 * The choice block (effects/choices.ts) with the SRD's choices (effects/srdFeatures.choices.ts): what a sheet lists,
 * pick limits, prerequisites, the mechanics a pick brings through the effect engine, swaps, the level-up's step,
 * and an instance's own choice and options (no names of a book: invented ones).
 */
import { innateSpells } from '../effects/innate';
import {
  CLASS_OWN_FEATURES, attacksPerActionOf, collectModifiers, deriveAttacks, draconicAncestryType, forgetChoiceSpell, learnChoiceSpell, levelUpChoices, pickChoice, readChoicePicks,
  SRD_FEATURES, sheetChoices, sheetModifiers, swapChoice, unpickChoice, withClassLevel, withSpellDamageMods,
  type ChoiceResult, type LearnedSpell, type MappingRow,
} from '../effects';
import { fifthEditionArmorClassBreakdown, fifthEditionSkillBreakdown } from '../fifthEdition';
import { featureMappingSchema } from '../../../validators/featureMappings';
import { fifthEditionCharacterDataSchema } from '../../../validators/game-systems/fifthEdition.schema';
import { ChoiceChangeSchema, ChoicesQuerySchema } from '../../../validators/characterChoices';

const stats = { strength: { score: 14 }, dexterity: { score: 16 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 12 }, charisma: { score: 16 } };
const sheet = (classes: Array<{ name: string; level: number; subclass?: string }>, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  characterName: 'Test', stats, proficiencyBonus: 2, classes, level: classes.reduce((t, c) => t + c.level, 0), featuresAndTraits: [], ...extra,
});
const NO_ROWS: MappingRow[] = [];

/** The sheet a successful change gives; the test fails on a refusal, with its reason. */
const ok = (result: ChoiceResult): Record<string, unknown> => {
  if (!result.ok) throw new Error(result.error);
  return result.sheet;
};
const error = (result: ChoiceResult): string => (result.ok ? 'accepted' : result.error);
const view = (data: unknown, feature: string, rows = NO_ROWS) => sheetChoices(data, rows).find((v) => v.feature === feature);
const names = (data: Record<string, unknown>) => (data.featuresAndTraits as Array<{ name: string }>).map((e) => e.name);

const FIGHTER_STYLE = 'class:fighter:fighting style';
const INVOCATIONS = 'class:warlock:eldritch invocations';
const PACT = 'class:warlock:pact boon';
const warlock = (level: number, extra: Record<string, unknown> = {}) => sheet([{ name: 'Warlock', level }], extra);
const withBlast = { spellcasting: { cantrips: ['Eldritch Blast'] } };

describe('the choices a sheet lists', () => {
  it('a class choice from its level: Fighting Style at fighter 1, paladin 2 (its own four), none at paladin 1', () => {
    const fighter = view(sheet([{ name: 'Fighter', level: 1 }]), FIGHTER_STYLE)!;
    expect(fighter).toMatchObject({ name: 'Fighting Style', count: 1, open: 1, picked: [] });
    expect(fighter.options.map((o) => o.name)).toEqual(['Archery', 'Defense', 'Dueling', 'Great Weapon Fighting', 'Protection', 'Two-Weapon Fighting']);
    expect(view(sheet([{ name: 'Paladin', level: 1 }]), 'class:paladin:fighting style')).toBeUndefined();
    expect(view(sheet([{ name: 'Paladin', level: 2 }]), 'class:paladin:fighting style')!.options.map((o) => o.name)).toEqual(['Defense', 'Dueling', 'Great Weapon Fighting', 'Protection']);
  });

  it('counts by the class table: invocations 2 at 2nd, 3 at 5th, 8 at 18th; metamagic 2, 3, 4; favored enemy 1, 2, 3', () => {
    expect([2, 4, 5, 7, 9, 12, 15, 18, 20].map((l) => view(warlock(l), INVOCATIONS)!.count)).toEqual([2, 2, 3, 4, 5, 6, 7, 8, 8]);
    expect([3, 10, 17].map((l) => view(sheet([{ name: 'Sorcerer', level: l }]), 'class:sorcerer:metamagic')!.count)).toEqual([2, 3, 4]);
    expect([1, 6, 14].map((l) => view(sheet([{ name: 'Ranger', level: l }]), 'class:ranger:favored enemy')!.count)).toEqual([1, 2, 3]);
    expect([1, 6, 10].map((l) => view(sheet([{ name: 'Ranger', level: l }]), 'class:ranger:natural explorer')!.count)).toEqual([1, 2, 3]);
    expect(view(warlock(1), INVOCATIONS)).toBeUndefined();
  });

  it('a subclass choice by its class level, a species choice by the race', () => {
    expect(view(sheet([{ name: 'Fighter', level: 9, subclass: 'Champion' }]), 'subclass:champion:additional fighting style')).toBeUndefined();
    expect(view(sheet([{ name: 'Fighter', level: 10, subclass: 'Champion' }]), 'subclass:champion:additional fighting style')).toMatchObject({ count: 1, open: 1 });
    expect(view(sheet([{ name: 'Fighter', level: 1 }], { race: 'Dragonborn' }), 'species:dragonborn:draconic ancestry')!.options).toHaveLength(10);
    expect(view(sheet([{ name: 'Fighter', level: 1 }], { race: 'Hill Dwarf' }), 'species:dragonborn:draconic ancestry')).toBeUndefined();
  });

  it('options show their unmet prerequisites', () => {
    const options = view(warlock(2), INVOCATIONS)!.options;
    expect(options.find((o) => o.name === 'Agonizing Blast')).toMatchObject({ available: false, unmet: ['Eldritch Blast'] });
    expect(options.find((o) => o.name === 'Lifedrinker')).toMatchObject({ available: false, unmet: ['level 12', 'Pact of the Blade'] });
    expect(options.find((o) => o.name === 'Armor of Shadows')).toMatchObject({ available: true, unmet: [] });
    // The prerequisite itself comes with the option, met or not, for the sheet's second line.
    expect(options.find((o) => o.name === 'Lifedrinker')?.prereq).toEqual({ level: 12, option: 'Pact of the Blade' });
    expect(options.find((o) => o.name === 'Armor of Shadows')?.prereq).toBeUndefined();
  });
});

describe('picking', () => {
  it('writes the pick and its entry; the entry\'s mechanics apply (Archery +2 with a ranged weapon)', () => {
    const data = ok(pickChoice(sheet([{ name: 'Fighter', level: 1 }], { inventory: [{ name: 'Longbow', equipped: true }] }), NO_ROWS, { feature: FIGHTER_STYLE, option: 'Archery' }));
    expect(readChoicePicks(data.choices)).toEqual([{ feature: FIGHTER_STYLE, option: 'archery', level: 1 }]);
    expect(data.featuresAndTraits).toEqual([{ name: 'Fighting Style: Archery', description: '', origin: { kind: 'class', owner: 'fighter', level: 1 } }]);
    const [bow] = deriveAttacks(data, collectModifiers({ sheet: data }));
    expect(bow.toHit.terms).toContainEqual(expect.objectContaining({ label: 'Archery', amount: 2 }));
    expect(view(data, FIGHTER_STYLE)).toMatchObject({ open: 0, picked: [{ option: 'archery', name: 'Archery' }] });
  });

  it('adds no second entry where the sheet lists one of that name already: it is picked', () => {
    const typed = sheet([{ name: 'Fighter', level: 1 }], { featuresAndTraits: [{ name: 'Fighting Style: Defense', description: 'typed' }] });
    expect(error(pickChoice(typed, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Defense' }))).toBe('Defense is picked already.');
  });

  it('copies an option\'s blocks onto its entry (Great Weapon Fighting: its reroll)', () => {
    const data = ok(pickChoice(sheet([{ name: 'Fighter', level: 1 }]), NO_ROWS, { feature: FIGHTER_STYLE, option: 'great weapon fighting' }));
    expect((data.featuresAndTraits as unknown[])[0]).toMatchObject({ name: 'Fighting Style: Great Weapon Fighting', reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true }, blocksMode: { reroll: 'computed' } });
  });

  it('takes a pick past the count and says so; refuses an unknown option and a second pick of one option', () => {
    const one = ok(pickChoice(sheet([{ name: 'Fighter', level: 1 }]), NO_ROWS, { feature: FIGHTER_STYLE, option: 'Defense' }));
    const two = ok(pickChoice(one, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Dueling' }));
    expect(view(two, FIGHTER_STYLE)).toMatchObject({ count: 1, open: 0, over: 1, picked: [{ name: 'Defense' }, { name: 'Dueling' }] });
    expect(names(ok(unpickChoice(two, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Defense' })))).toEqual(['Fighting Style: Dueling']);
    expect(error(pickChoice(one, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Defense' }))).toBe('Defense is picked already.');
    expect(error(pickChoice(one, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Blind Fighting' }))).toBe('Blind Fighting is not an option of Fighting Style.');
    expect(error(pickChoice(one, NO_ROWS, { feature: INVOCATIONS, option: 'Beast Speech' }))).toBe(`The character has no choice ${INVOCATIONS}.`);
  });

  it('a Fighting Style option once only, across the class\'s style and the Champion\'s second one', () => {
    const base = sheet([{ name: 'Fighter', level: 10, subclass: 'Champion' }]);
    const first = ok(pickChoice(base, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Archery' }));
    const second = 'subclass:champion:additional fighting style';
    expect(view(first, second)!.options.find((o) => o.name === 'Archery')).toMatchObject({ available: false, unmet: ['taken already'] });
    expect(error(pickChoice(first, NO_ROWS, { feature: second, option: 'Archery' }))).toBe('Archery is taken already.');
    const both = ok(pickChoice(first, NO_ROWS, { feature: second, option: 'Defense' }));
    expect(names(both)).toEqual(['Fighting Style: Archery', 'Fighting Style: Defense']);
    expect((both.featuresAndTraits as unknown[])[1]).toMatchObject({ origin: { kind: 'subclass', owner: 'champion', level: 10 } });
  });
});

describe('prerequisites', () => {
  it('a cantrip known (Agonizing Blast: Eldritch Blast); its damage then gets the Charisma modifier, no other spell\'s', () => {
    expect(view(ok(pickChoice(warlock(2), NO_ROWS, { feature: INVOCATIONS, option: 'Agonizing Blast' })), INVOCATIONS)!.picked).toEqual([{ option: 'agonizing blast', name: 'Agonizing Blast', unmet: ['Eldritch Blast'] }]);
    const data = ok(pickChoice(warlock(2, withBlast), NO_ROWS, { feature: INVOCATIONS, option: 'Agonizing Blast' }));
    const mods = sheetModifiers(data);
    expect(withSpellDamageMods([{ expression: '1d10', type: 'force' }], data, mods, { level: 0, name: 'Eldritch Blast' })[0]).toMatchObject({ expression: '1d10+3', terms: [{ label: 'Agonizing Blast', amount: 3 }] });
    expect(withSpellDamageMods([{ expression: '1d10', type: 'fire' }], data, mods, { level: 0, name: 'Fire Bolt' })[0].expression).toBe('1d10');
    expect(withSpellDamageMods([{ expression: '1d10', type: 'force' }], data, mods, { level: 0 })[0].expression).toBe('1d10');
  });

  it('a level in the class (Mire the Mind: 5th), which also gives the once-a-long-rest use', () => {
    expect(view(ok(pickChoice(warlock(4), NO_ROWS, { feature: INVOCATIONS, option: 'Mire the Mind' })), INVOCATIONS)!.picked[0].unmet).toEqual(['level 5']);
    const data = ok(pickChoice(warlock(5), NO_ROWS, { feature: INVOCATIONS, option: 'Mire the Mind' }));
    expect((data.featuresAndTraits as unknown[])[0]).toMatchObject({ name: 'Mire the Mind', uses: { max: 1, used: 0, recharge: 'long' } });
    // Its spell is cast by that use and a pact slot, at the slot's level.
    const cast = () => innateSpells({ ...data, spellcasting: { pactSlots: { level: 3, total: 2, expended: 0 } } });
    expect(cast()).toMatchObject([{ spell: 'Slow', level: 3, pactSlot: 'pact', cost: { names: ['Mire the Mind'], amount: 1, left: 1 } }]);
    (data.featuresAndTraits as Array<{ uses: { used: number } }>)[0].uses.used = 1;
    expect(cast()[0].uses).toMatchObject({ max: 0 });
  });

  it('a sheet from before the pact slots were kept apart casts it with the slots it has', () => {
    const data = ok(pickChoice(warlock(5), NO_ROWS, { feature: INVOCATIONS, option: 'Mire the Mind' }));
    const cast = (spellcasting: object) => innateSpells({ ...data, spellcasting })[0];
    expect(cast({ slots: { 3: { total: 2, expended: 0 } } })).toMatchObject({ level: 3, pactSlot: 3 });
    // Another class's slots are among them: the warlock's level, by its class.
    expect(cast({ slots: { 3: { total: 5, expended: 0 }, 4: { total: 1, expended: 0 } } })).toMatchObject({ level: 3, pactSlot: 3 });
    // Slots set by hand: the highest there are.
    expect(cast({ slots: { 2: { total: 2, expended: 0 } }, pactSlots: { level: 1, total: 0, expended: 0 } })).toMatchObject({ level: 2, pactSlot: 2 });
  });

  it('a pact boon picked (Thirsting Blade: Pact of the Blade, 5th); then two attacks; the boon taken back under it leaves it with what it lacks', () => {
    expect(view(ok(pickChoice(warlock(5), NO_ROWS, { feature: INVOCATIONS, option: 'Thirsting Blade' })), INVOCATIONS)!.picked[0].unmet).toEqual(['Pact of the Blade']);
    const pact = ok(pickChoice(warlock(5), NO_ROWS, { feature: PACT, option: 'Pact of the Blade' }));
    const data = ok(pickChoice(pact, NO_ROWS, { feature: INVOCATIONS, option: 'Thirsting Blade' }));
    expect(attacksPerActionOf(sheetModifiers(data), data)).toEqual({ count: 2, from: 'Thirsting Blade' });
    expect(view(data, INVOCATIONS)!.picked[0]).not.toHaveProperty('unmet');
    const boonless = ok(unpickChoice(data, NO_ROWS, { feature: PACT, option: 'Pact of the Blade' }));
    expect(names(boonless)).toEqual(['Thirsting Blade']);
    expect(view(boonless, INVOCATIONS)!.picked[0].unmet).toEqual(['Pact of the Blade']);
    const without = ok(unpickChoice(data, NO_ROWS, { feature: INVOCATIONS, option: 'Thirsting Blade' }));
    expect(names(without)).toEqual(['Pact of the Blade']);
    expect(attacksPerActionOf(sheetModifiers(without), without)).toBeUndefined();
  });

  it('a pact boon typed on an older sheet counts too', () => {
    const typed = warlock(5, { featuresAndTraits: [{ name: 'Pact of the Blade', description: '' }] });
    expect(pickChoice(typed, NO_ROWS, { feature: INVOCATIONS, option: 'Thirsting Blade' }).ok).toBe(true);
  });
});

describe('mechanics of other options', () => {
  it('Beguiling Influence: proficiency in Deception and Persuasion', () => {
    const before = fifthEditionSkillBreakdown(warlock(2), 'deception').total;
    const data = ok(pickChoice(warlock(2), NO_ROWS, { feature: INVOCATIONS, option: 'Beguiling Influence' }));
    expect(fifthEditionSkillBreakdown(data, 'deception').total).toBe(before + 2);
    expect(fifthEditionSkillBreakdown(data, 'persuasion').total).toBe(fifthEditionSkillBreakdown(warlock(2), 'persuasion').total + 2);
  });

  it('Pact of the Tome: the cantrips to learn come back with the pick', () => {
    const result = pickChoice(warlock(3), NO_ROWS, { feature: PACT, option: 'Pact of the Tome' });
    expect(result).toMatchObject({ ok: true, learn: { pick: { count: 3, level: 0 } } });
  });

  it('Draconic Ancestry names the feature entry, and the resistance follows it', () => {
    const base = sheet([{ name: 'Fighter', level: 1 }], { race: 'Dragonborn', featuresAndTraits: [{ name: 'Draconic Ancestry', description: 'text' }, { name: 'Damage Resistance', description: '' }] });
    const resists = (data: unknown) => collectModifiers({ sheet: data }).flatMap((m) => (m.modifier.kind === 'resist' ? m.modifier.damage : []));
    const red = ok(pickChoice(base, NO_ROWS, { feature: 'species:dragonborn:draconic ancestry', option: 'Red' }));
    expect(resists(base)).toEqual([]);
    expect(red.featuresAndTraits).toEqual([{ name: 'Draconic Ancestry (Red)', description: 'text' }, { name: 'Damage Resistance', description: '' }]);
    expect(resists(red)).toEqual(['fire']);
    const back = ok(unpickChoice(red, NO_ROWS, { feature: 'species:dragonborn:draconic ancestry', option: 'red' }));
    expect(names(back)).toEqual(['Draconic Ancestry', 'Damage Resistance']);
    expect(back.choices).toEqual([]);
  });

  it('Dragon Ancestor (Draconic Bloodline): written as an entry where none is listed; Elemental Affinity reads its type', () => {
    const data = ok(pickChoice(sheet([{ name: 'Sorcerer', level: 1, subclass: 'Draconic Bloodline' }]), NO_ROWS, { feature: 'subclass:draconic bloodline:dragon ancestor', option: 'Silver' }));
    expect(names(data)).toEqual(['Dragon Ancestor (Silver)']);
    expect(draconicAncestryType(data)).toBe('cold');
  });

  it('Favored Enemy: humanoids need their races as text; the picks name the entry', () => {
    const ranger = sheet([{ name: 'Ranger', level: 6 }]);
    const feature = 'class:ranger:favored enemy';
    const one = ok(pickChoice(ranger, NO_ROWS, { feature, option: 'Beasts' }));
    expect(error(pickChoice(one, NO_ROWS, { feature, option: 'Humanoids' }))).toBe('Humanoids needs a text.');
    const two = ok(pickChoice(one, NO_ROWS, { feature, option: 'Humanoids', detail: 'gnolls and orcs (Gnoll)' }));
    expect(names(two)).toEqual(['Favored Enemy (Beasts, Humanoids: gnolls and orcs Gnoll)']);
    expect(readChoicePicks(two.choices)[1]).toEqual({ feature, option: 'humanoids', level: 6, detail: 'gnolls and orcs (Gnoll)' });
  });

  it('keeps the words typed into the feature\'s entry, when a pick is added and when one is taken back', () => {
    const typed = sheet([{ name: 'Ranger', level: 6 }], { featuresAndTraits: [{ name: 'Favored Enemy (Beasts, the pack from the pass)', description: '' }] });
    const two = ok(pickChoice(typed, NO_ROWS, { feature: 'class:ranger:favored enemy', option: 'Undead' }));
    expect(names(two)).toEqual(['Favored Enemy (Beasts, Undead, the pack from the pass)']);
    expect(names(ok(unpickChoice(two, NO_ROWS, { feature: 'class:ranger:favored enemy', option: 'Beasts' })))).toEqual(['Favored Enemy (Undead, the pack from the pass)']);
    // A pick with a text of its own goes with exactly that text.
    const folk = ok(pickChoice(typed, NO_ROWS, { feature: 'class:ranger:favored enemy', option: 'Humanoids', detail: 'orcs, goblins' }));
    expect(names(ok(unpickChoice(folk, NO_ROWS, { feature: 'class:ranger:favored enemy', option: 'Humanoids' })))).toEqual(names(typed));
  });

  it('leaves no words in an entry that had none, when its last pick is taken back', () => {
    const bare = sheet([{ name: 'Ranger', level: 6 }], { featuresAndTraits: [{ name: 'Favored Enemy', description: '' }] });
    const one = ok(pickChoice(bare, NO_ROWS, { feature: 'class:ranger:favored enemy', option: 'Undead' }));
    expect(names(ok(unpickChoice(one, NO_ROWS, { feature: 'class:ranger:favored enemy', option: 'Undead' })))).toEqual(['Favored Enemy']);
  });

  it('Metamagic picks are stored and listed, with no effect of their own', () => {
    const feature = 'class:sorcerer:metamagic';
    const one = ok(pickChoice(sheet([{ name: 'Sorcerer', level: 3 }]), NO_ROWS, { feature, option: 'Quickened Spell' }));
    const two = ok(pickChoice(one, NO_ROWS, { feature, option: 'Twinned Spell' }));
    expect(names(two)).toEqual(['Metamagic (Quickened Spell, Twinned Spell)']);
    expect(collectModifiers({ sheet: two })).toEqual(collectModifiers({ sheet: sheet([{ name: 'Sorcerer', level: 3 }]) }));
  });
});

describe('swapping an invocation on a level', () => {
  /** Three known at warlock 5, then a level gained: the 6th is the level a swap is made at. */
  const picked = () => {
    let data: Record<string, unknown> = warlock(5);
    for (const option of ['Armor of Shadows', 'Beast Speech', 'Eldritch Sight']) data = ok(pickChoice(data, NO_ROWS, { feature: INVOCATIONS, option }));
    return data;
  };
  const three = () => withClassLevel(picked(), 'Warlock', 6);

  it('one known replaced by one learnable at the level, once per class level', () => {
    const swapped = ok(swapChoice(three(), NO_ROWS, { feature: INVOCATIONS, out: 'Beast Speech', option: 'Mire the Mind' }));
    expect(names(swapped)).toEqual(['Armor of Shadows', 'Eldritch Sight', 'Mire the Mind']);
    expect(readChoicePicks(swapped.choices)[2]).toEqual({ feature: INVOCATIONS, option: 'mire the mind', level: 6, replaced: 'beast speech' });
    expect(error(swapChoice(swapped, NO_ROWS, { feature: INVOCATIONS, out: 'Eldritch Sight', option: 'Misty Visions' }))).toBe('Eldritch Invocations: one replaced already at level 6.');
    // At the next level, another.
    expect(swapChoice(withClassLevel(swapped, 'Warlock', 7), NO_ROWS, { feature: INVOCATIONS, out: 'Eldritch Sight', option: 'Misty Visions' }).ok).toBe(true);
  });

  it('refuses a swap called directly at the level every pick was made at (no level gained since), as swapOpen says', () => {
    expect(view(picked(), INVOCATIONS)!.swapOpen).toBe(false);
    expect(error(swapChoice(picked(), NO_ROWS, { feature: INVOCATIONS, out: 'Beast Speech', option: 'Mire the Mind' }))).toBe('Eldritch Invocations: none known from before level 5 to replace.');
    // An old sheet's pick without a level counts as earlier.
    const unlevelled = { ...picked(), choices: readChoicePicks(picked().choices).map(({ level: _l, ...p }, i) => (i === 0 ? p : { ...p, level: 5 })) };
    expect(swapChoice(unlevelled, NO_ROWS, { feature: INVOCATIONS, out: 'Beast Speech', option: 'Mire the Mind' }).ok).toBe(true);
  });

  it('warns of an option not learnable at the level, refuses a choice without swaps and an option not known', () => {
    expect(view(ok(swapChoice(three(), NO_ROWS, { feature: INVOCATIONS, out: 'Beast Speech', option: 'Ascendant Step' })), INVOCATIONS)!.picked).toContainEqual({ option: 'ascendant step', name: 'Ascendant Step', unmet: ['level 9'] });
    expect(error(swapChoice(three(), NO_ROWS, { feature: INVOCATIONS, out: 'Mask of Many Faces', option: 'Misty Visions' }))).toBe('Mask of Many Faces is not picked for Eldritch Invocations.');
    const fighter = ok(pickChoice(sheet([{ name: 'Fighter', level: 2 }]), NO_ROWS, { feature: FIGHTER_STYLE, option: 'Archery' }));
    expect(error(swapChoice(fighter, NO_ROWS, { feature: FIGHTER_STYLE, out: 'Archery', option: 'Defense' }))).toBe('Fighting Style options are not replaced.');
  });
});

describe('the swap a choice offers on the sheet (swapOpen)', () => {
  const pick = (data: Record<string, unknown>, option: string) => ok(pickChoice(data, NO_ROWS, { feature: INVOCATIONS, option }));
  it('none while every pick is of this class level; one once a level is gained; none after the swap at that level', () => {
    const two = pick(pick(warlock(2), 'Armor of Shadows'), 'Beast Speech');
    expect(view(two, INVOCATIONS)).toMatchObject({ swap: 'classLevel', swapOpen: false });
    const third = withClassLevel(two, 'Warlock', 3);
    expect(view(third, INVOCATIONS)!.swapOpen).toBe(true);
    const swapped = ok(swapChoice(third, NO_ROWS, { feature: INVOCATIONS, out: 'Beast Speech', option: 'Eldritch Sight' }));
    expect(view(swapped, INVOCATIONS)!.swapOpen).toBe(false);
    // The answer of the swap says so too, read after the replacement is marked.
    expect((swapChoice(third, NO_ROWS, { feature: INVOCATIONS, out: 'Beast Speech', option: 'Eldritch Sight' }) as { view: { swapOpen: boolean } }).view.swapOpen).toBe(false);
    expect(view(withClassLevel(swapped, 'Warlock', 4), INVOCATIONS)!.swapOpen).toBe(true);
  });

  it('a choice without swaps has no flag', () => {
    expect(view(sheet([{ name: 'Fighter', level: 1 }]), FIGHTER_STYLE)).not.toHaveProperty('swapOpen');
  });
});

describe("Pact of the Tome's cantrips (a pick's learn)", () => {
  const cantrip = (name: string, classes = ['Wizard']): LearnedSpell => ({ name, level: 0, classes });
  const tome = () => ok(pickChoice(warlock(3, { spellcasting: { cantrips: ['Eldritch Blast'], spells: [] } }), NO_ROWS, { feature: PACT, option: 'Pact of the Tome' }));
  const learn = (data: Record<string, unknown>, spell: LearnedSpell) => learnChoiceSpell(data, NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell });
  const tomeView = (data: unknown) => view(data, PACT)!.picked[0].learn;
  const FROM = { feature: PACT, option: 'pact of the tome' };
  const casting = (data: Record<string, unknown>) => data.spellcasting as { cantrips: string[]; spells: Array<Record<string, unknown>> };
  const rowNames = (data: Record<string, unknown>) => casting(data).spells.map((s) => s.name);

  it('the list shows the count, the cantrips chosen and how many are open; another option has none', () => {
    expect(tomeView(tome())).toEqual({ count: 3, level: 0, spells: [], open: 3 });
    const blade = ok(pickChoice(warlock(3), NO_ROWS, { feature: PACT, option: 'Pact of the Blade' }));
    expect(view(blade, PACT)!.picked[0]).not.toHaveProperty('learn');
  });

  it('a cantrip from any class list lands in the spells as a row marked with the pick, and on the pick, three at most', () => {
    let data = tome();
    const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'];
    [['Guidance', 'Cleric'], ['Shillelagh', 'Druid'], ['Vicious Mockery', 'Bard']].forEach(([name, cls], i) => { data = ok(learn(data, { ...cantrip(name, [cls]), librarySpellId: ids[i] })); });
    expect(casting(data).cantrips).toEqual(['Eldritch Blast']);
    expect(casting(data).spells[0]).toEqual({ level: 0, name: 'Guidance', prepared: false, ritual: false, concentration: false, librarySpellId: ids[0], fromChoice: FROM });
    expect(rowNames(data)).toEqual(['Guidance', 'Shillelagh', 'Vicious Mockery']);
    // The sheet schema keeps the mark, so a save does not drop it.
    expect(fifthEditionCharacterDataSchema.pick({ spellcasting: true }).parse({ spellcasting: data.spellcasting }).spellcasting!.spells![0]).toHaveProperty('fromChoice', FROM);
    expect(readChoicePicks(data.choices)[0]).toEqual({ feature: PACT, option: 'pact of the tome', level: 3, spells: ['Guidance', 'Shillelagh', 'Vicious Mockery'] });
    expect(tomeView(data)).toMatchObject({ spells: ['Guidance', 'Shillelagh', 'Vicious Mockery'], open: 0 });
    expect(error(learn(data, cantrip('Light')))).toBe('Pact of the Tome has all 3 cantrips.');
  });

  it('refuses a spell above a cantrip, one known already, one chosen already, an option not picked or without learn', () => {
    const data = ok(learn(tome(), cantrip('Guidance', ['Cleric'])));
    expect(error(learn(data, { name: 'Magic Missile', level: 1, classes: ['Wizard'] }))).toBe('Magic Missile is not a cantrip.');
    expect(error(learn(data, cantrip('Eldritch Blast', ['Warlock'])))).toBe('Eldritch Blast is known already.');
    expect(error(learn(data, cantrip('guidance', ['Cleric'])))).toBe('guidance is chosen already.');
    expect(error(learnChoiceSpell(warlock(3), NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell: cantrip('Light') }))).toBe('Pact of the Tome is not picked for Pact Boon.');
    const blade = ok(pickChoice(warlock(3), NO_ROWS, { feature: PACT, option: 'Pact of the Blade' }));
    expect(error(learnChoiceSpell(blade, NO_ROWS, { feature: PACT, option: 'Pact of the Blade', spell: cantrip('Light') }))).toBe('Pact of the Blade lets the character pick no spells.');
  });

  it("a mapping's class list is kept (Bonus Cantrip's druid list, as an instance's option might name one)", () => {
    const rows: MappingRow[] = [{ kind: 'class', owner: '*', name: 'pact of the tome', mapping: { learn: { pick: { count: 1, level: 0, list: 'druid' } } } }];
    const data = ok(pickChoice(warlock(3), rows, { feature: PACT, option: 'Pact of the Tome' }));
    expect(error(learnChoiceSpell(data, rows, { feature: PACT, option: 'Pact of the Tome', spell: cantrip('Light', ['Wizard']) }))).toBe('Light is not on the druid spell list.');
    expect(learnChoiceSpell(data, rows, { feature: PACT, option: 'Pact of the Tome', spell: cantrip('Shillelagh', ['Druid']) }).ok).toBe(true);
  });

  it('a pick of rituals takes no other spell, and says so to the picker', () => {
    const rows: MappingRow[] = [{ kind: 'class', owner: '*', name: 'pact of the tome', mapping: { learn: { pick: { count: 2, level: 1, ritual: true } } } }];
    const data = ok(pickChoice(warlock(3), rows, { feature: PACT, option: 'Pact of the Tome' }));
    const spell = (name: string, ritual: boolean): LearnedSpell => ({ name, level: 1, ritual, classes: ['Wizard'] });
    expect(error(learnChoiceSpell(data, rows, { feature: PACT, option: 'Pact of the Tome', spell: spell('Shield', false) }))).toBe('Shield is no ritual.');
    const learned = learnChoiceSpell(data, rows, { feature: PACT, option: 'Pact of the Tome', spell: spell('Alarm', true) });
    expect(learned).toMatchObject({ ok: true, view: { picked: [{ learn: { ritual: true, open: 1 } }] } });
  });

  it('takes a spell from any of the classes to choose from, and writes the ability the mapping names', () => {
    const rows: MappingRow[] = [{ kind: 'class', owner: '*', name: 'pact of the tome', mapping: { learn: { pick: { count: 2, level: 0, lists: ['druid', 'bard'] }, ability: 'wis' } } }];
    const data = ok(pickChoice(warlock(3), rows, { feature: PACT, option: 'Pact of the Tome' }));
    const learned = (spell: LearnedSpell) => learnChoiceSpell(data, rows, { feature: PACT, option: 'Pact of the Tome', spell });
    expect(error(learned(cantrip('Light', ['Wizard'])))).toBe('Light is not on the druid or bard spell list.');
    expect(ok(learned(cantrip('Shillelagh', ['Druid']))).spellcasting).toMatchObject({ spells: [expect.objectContaining({ name: 'Shillelagh', ability: 'wis' })] });
  });

  it('forget takes one back from the pick and the cantrips; taking the boon back takes them all', () => {
    const two = ok(learn(ok(learn(tome(), cantrip('Guidance'))), cantrip('Light')));
    const one = ok(forgetChoiceSpell(two, NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell: 'guidance' }));
    expect(rowNames(one)).toEqual(['Light']);
    expect(tomeView(one)).toMatchObject({ spells: ['Light'], open: 2 });
    expect(error(forgetChoiceSpell(one, NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell: 'Guidance' }))).toBe('Guidance is not chosen for Pact of the Tome.');
    const none = ok(forgetChoiceSpell(one, NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell: 'Light' }));
    expect(readChoicePicks(none.choices)[0]).not.toHaveProperty('spells');
    const back = ok(unpickChoice(two, NO_ROWS, { feature: PACT, option: 'Pact of the Tome' }));
    expect(casting(back)).toEqual({ cantrips: ['Eldritch Blast'], spells: [] });
  });

  it('takes back only the row the pick wrote: the same cantrip from a class, a species or typed by name stays', () => {
    const learned = ok(learn(tome(), cantrip('Light')));
    // Later the character knows Light from elsewhere too: typed in the cantrips, and as a row of its own (a class's, a feat's).
    const elsewhere = { ...learned, spellcasting: { ...casting(learned), cantrips: ['Eldritch Blast', 'Light'], spells: [...casting(learned).spells, { level: 0, name: 'Light', prepared: false, ritual: false, concentration: false, class: 'Cleric' }] } };
    const forgot = ok(forgetChoiceSpell(elsewhere, NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell: 'Light' }));
    expect(casting(forgot)).toEqual({ cantrips: ['Eldritch Blast', 'Light'], spells: [{ level: 0, name: 'Light', prepared: false, ritual: false, concentration: false, class: 'Cleric' }] });
    const unpicked = ok(unpickChoice(elsewhere, NO_ROWS, { feature: PACT, option: 'Pact of the Tome' }));
    expect(casting(unpicked)).toEqual(casting(forgot));
    // A row the pick wrote and the player removed by hand: nothing else is taken in its place.
    const removed = { ...learned, spellcasting: { cantrips: ['Eldritch Blast', 'Light'], spells: [] } };
    expect(casting(ok(forgetChoiceSpell(removed, NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell: 'Light' })))).toEqual({ cantrips: ['Eldritch Blast', 'Light'], spells: [] });
  });
});

describe('the level-up step', () => {
  it('what a level opens: a new choice, more picks, a swap; nothing for a level that opens none', () => {
    const at = (before: Record<string, unknown>, className: string, level: number) =>
      levelUpChoices(before, withClassLevel(before, className, level), NO_ROWS).map((c) => ({ feature: c.feature, gained: c.gained, open: c.open, swapOffered: c.swapOffered }));
    expect(at(sheet([{ name: 'Paladin', level: 1 }]), 'Paladin', 2)).toEqual([{ feature: 'class:paladin:fighting style', gained: 1, open: 1, swapOffered: false }]);
    expect(at(sheet([{ name: 'Sorcerer', level: 2 }]), 'Sorcerer', 3)).toEqual([{ feature: 'class:sorcerer:metamagic', gained: 2, open: 2, swapOffered: false }]);
    expect(at(sheet([{ name: 'Ranger', level: 5 }]), 'Ranger', 6)).toEqual([
      { feature: 'class:ranger:favored enemy', gained: 1, open: 2, swapOffered: false },
      { feature: 'class:ranger:natural explorer', gained: 1, open: 2, swapOffered: false },
    ]);
    const known = ok(pickChoice(ok(pickChoice(warlock(4), NO_ROWS, { feature: INVOCATIONS, option: 'Beast Speech' })), NO_ROWS, { feature: INVOCATIONS, option: 'Eldritch Sight' }));
    expect(at(known, 'Warlock', 5)).toEqual([{ feature: INVOCATIONS, gained: 1, open: 1, swapOffered: true }]);
    // 3rd level: no new invocation, still a swap; the Pact Boon is new.
    expect(at(warlock(2), 'Warlock', 3)).toEqual([{ feature: PACT, gained: 1, open: 1, swapOffered: false }]);
    expect(at(withClassLevel(known, 'Warlock', 2), 'Warlock', 3).map((c) => c.feature)).toEqual([INVOCATIONS, PACT]);
    expect(at(sheet([{ name: 'Fighter', level: 2 }]), 'Fighter', 3)).toEqual([]);
  });

  it('a skipped choice stays open on the sheet', () => {
    const after = withClassLevel(sheet([{ name: 'Fighter', level: 1 }]), 'Fighter', 2);
    expect(sheetChoices(after, NO_ROWS).filter((v) => v.open > 0).map((v) => [v.feature, v.open])).toEqual([[FIGHTER_STYLE, 1]]);
  });

  it('withClassLevel: a class raised or added, the total level with it', () => {
    expect(withClassLevel(sheet([{ name: 'Fighter', level: 3 }]), 'fighter', 4)).toMatchObject({ classes: [{ name: 'Fighter', level: 4 }], level: 4 });
    expect(withClassLevel(sheet([{ name: 'Fighter', level: 3 }]), 'Warlock', 1)).toMatchObject({ classes: [{ name: 'Fighter', level: 3 }, { name: 'Warlock', level: 1 }], level: 4 });
    expect(withClassLevel({ class: 'Ranger', level: 5 }, 'Ranger', 6)).toMatchObject({ classes: [{ name: 'Ranger', level: 6 }], level: 6 });
  });
});

describe("an instance's own choice and options (FeatureMapping rows)", () => {
  // Invented names: a book's belong to an instance's database, never here.
  const rows: MappingRow[] = [
    { kind: 'class', owner: 'test class', name: 'rune choice', mapping: { choice: { name: 'Rune Choice', count: { class: 'test class', steps: [{ level: 1, value: 1 }, { level: 4, value: 2 }] }, options: [{ name: 'Ward Rune' }, { name: 'Late Rune', prereq: { level: 4 } }] } } },
    { kind: 'class', owner: '*', name: 'ward rune', mapping: { effects: [{ name: 'Ward Rune', source: { kind: 'feature', name: 'Ward Rune' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }] } },
    { kind: 'class', owner: 'warlock', name: 'eldritch invocations', mapping: { choice: { name: 'ignored', count: 1, options: [{ name: 'Test Invocation' }, { name: 'Beast Speech' }], extend: true } } },
  ];

  it('lists, counts and checks them as the SRD\'s; an option\'s effects are copied onto its entry and apply', () => {
    const base = sheet([{ name: 'Test Class', level: 1 }]);
    expect(view(base, 'class:test class:rune choice', rows)).toMatchObject({ name: 'Rune Choice', count: 1, open: 1 });
    expect(view(base, 'class:test class:rune choice', rows)!.options).toContainEqual(expect.objectContaining({ name: 'Late Rune', available: false, unmet: ['level 4'] }));
    const data = ok(pickChoice(base, rows, { feature: 'class:test class:rune choice', option: 'Ward Rune' }));
    expect((data.featuresAndTraits as unknown[])[0]).toMatchObject({ name: 'Ward Rune', effects: [{ name: 'Ward Rune' }], blocksMode: { effects: 'computed' } });
    expect(fifthEditionArmorClassBreakdown(data).terms).toContainEqual(expect.objectContaining({ label: 'Ward Rune', amount: 1 }));
    expect(view(base, 'class:test class:rune choice')).toBeUndefined();
  });

  it('adds options to an SRD choice with `extend`, each name once, the SRD\'s fields kept', () => {
    const v = view(warlock(2), INVOCATIONS, rows)!;
    expect(v.name).toBe('Eldritch Invocations');
    expect(v.count).toBe(2);
    expect(v.options.map((o) => o.name).filter((n) => n === 'Beast Speech' || n === 'Test Invocation')).toEqual(['Beast Speech', 'Test Invocation']);
  });
});

describe('stored data and requests', () => {
  it('reads picks defensively', () => {
    expect(readChoicePicks('x')).toEqual([]);
    expect(readChoicePicks([{ feature: 'A', option: ' B ', level: 40, detail: '' }, { option: 'c' }, null])).toEqual([{ feature: 'a', option: 'b' }]);
    expect(readChoicePicks([{ feature: 'a', option: 'b', spells: [' Light ', 'light', 3, ''] }])).toEqual([{ feature: 'a', option: 'b', spells: ['Light'] }]);
  });

  it('the sheet schema takes picks as an optional list', () => {
    const parse = (choices: unknown) => fifthEditionCharacterDataSchema.pick({ choices: true }).safeParse({ choices }).success;
    expect(parse(undefined)).toBe(true);
    expect(parse([{ feature: INVOCATIONS, option: 'beast speech', level: 2 }])).toBe(true);
    expect(parse([{ feature: INVOCATIONS, option: '' }])).toBe(false);
    expect(parse([{ feature: PACT, option: 'pact of the tome', spells: ['Light'] }])).toBe(true);
    expect(parse([{ feature: PACT, option: 'pact of the tome', spells: [''] }])).toBe(false);
    expect(parse(Array.from({ length: 61 }, () => ({ feature: 'a', option: 'b' })))).toBe(false);
  });

  it('a mapping takes a choice; its option names stay plain', () => {
    const choice = { name: 'Rune Choice', count: 1, options: [{ name: 'Ward Rune', prereq: { level: 3, option: 'Other' } }] };
    expect(featureMappingSchema.safeParse({ choice }).success).toBe(true);
    expect(featureMappingSchema.safeParse({ choice: { ...choice, options: [{ name: 'Ward (Rune)' }] } }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ choice: { ...choice, options: [{ name: 'A' }, { name: 'a' }] } }).success).toBe(false);
    expect(featureMappingSchema.safeParse({ choice: { ...choice, swap: 'always' } }).success).toBe(false);
  });

  it('the requests', () => {
    expect(ChoiceChangeSchema.safeParse({ action: 'pick', feature: FIGHTER_STYLE, option: 'Archery' }).success).toBe(true);
    expect(ChoiceChangeSchema.safeParse({ action: 'swap', feature: INVOCATIONS, option: 'Archery' }).success).toBe(false);
    expect(ChoiceChangeSchema.safeParse({ action: 'pick', feature: FIGHTER_STYLE, option: 'Archery', extra: 1 }).success).toBe(false);
    expect(ChoiceChangeSchema.safeParse({ action: 'learn', feature: PACT, option: 'Pact of the Tome', spellId: 'abc' }).success).toBe(true);
    expect(ChoiceChangeSchema.safeParse({ action: 'learn', feature: PACT, option: 'Pact of the Tome', spell: 'Light' }).success).toBe(false);
    expect(ChoiceChangeSchema.safeParse({ action: 'forget', feature: PACT, option: 'Pact of the Tome', spell: 'Light' }).success).toBe(true);
    expect(ChoicesQuerySchema.safeParse({ class: 'Warlock', level: '5' }).success).toBe(true);
    expect(ChoicesQuerySchema.safeParse({ class: 'Warlock' }).success).toBe(false);
  });
});

describe('a sheet from before the choice block: its listed entries are its picks', () => {
  const fighter = (features: unknown[], extra: Record<string, unknown> = {}) => sheet([{ name: 'Fighter', level: 5 }], { featuresAndTraits: features, ...extra });

  it('a listed Fighting Style is picked, so a second one is past the count', () => {
    for (const entry of ['Fighting Style: Defense', { name: 'Defense' }]) {
      const data = fighter([entry]);
      expect(view(data, FIGHTER_STYLE)).toMatchObject({ open: 0, over: 0, picked: [{ option: 'defense', name: 'Defense' }] });
      expect(view(ok(pickChoice(data, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Archery' })), FIGHTER_STYLE)).toMatchObject({ over: 1 });
    }
    // Read only: nothing is written into the sheet by looking at it.
    const data = fighter(['Fighting Style: Defense']);
    sheetChoices(data, NO_ROWS);
    expect(data.choices).toBeUndefined();
  });

  it('a listed style of a multiclass counts once, for one of the classes', () => {
    const data = sheet([{ name: 'Fighter', level: 1 }, { name: 'Paladin', level: 2 }], { featuresAndTraits: ['Fighting Style: Defense'] });
    expect(view(data, FIGHTER_STYLE)).toMatchObject({ open: 0, over: 0 });
    expect(view(data, 'class:paladin:fighting style')).toMatchObject({ open: 1, over: 0, picked: [] });
  });

  it('taking it back removes the typed entry, under either field', () => {
    const data = fighter(['Defense'], { features: [{ name: 'Fighting Style: Defense' }, { name: 'Second Wind' }] });
    const next = ok(unpickChoice(data, NO_ROWS, { feature: FIGHTER_STYLE, option: 'Defense' }));
    expect(view(next, FIGHTER_STYLE)).toMatchObject({ open: 1, picked: [] });
    expect(next.features).toEqual([{ name: 'Second Wind' }]);
  });

  it('invocations and the pact boon too', () => {
    const data = warlock(3, { featuresAndTraits: ["Devil\u2019s Sight", 'Armor of Shadows', 'Pact of the Tome'] });
    expect(view(data, INVOCATIONS)).toMatchObject({ open: 0, over: 0 });
    expect(view(data, PACT)).toMatchObject({ open: 0, picked: [{ option: 'pact of the tome' }] });
    // A change that needs the pick stores it.
    const learned = ok(learnChoiceSpell(data, NO_ROWS, { feature: PACT, option: 'Pact of the Tome', spell: { name: 'Light', level: 0 } }));
    expect(readChoicePicks(learned.choices)).toContainEqual({ feature: PACT, option: 'pact of the tome', spells: ['Light'] });
  });

  it('a pick typed in a second entry of the feature can be taken back, its text kept', () => {
    const enemy = 'class:ranger:favored enemy';
    const second = { name: 'Favored Enemy (Undead)', description: 'My own note' };
    for (const extra of [{ featuresAndTraits: ['Favored Enemy (Beasts)', second] }, { featuresAndTraits: ['Favored Enemy (Beasts)'], features: [second] }]) {
      const data = sheet([{ name: 'Ranger', level: 6 }], extra);
      const next = ok(unpickChoice(data, NO_ROWS, { feature: enemy, option: 'Undead' }));
      expect(view(next, enemy)).toMatchObject({ open: 1, picked: [{ option: 'beasts' }] });
      expect(JSON.stringify(next)).toContain('My own note');
    }
    // Listed only in the old field: the entry written for the sheet keeps what is left.
    const old = sheet([{ name: 'Ranger', level: 6 }], { features: ['Favored Enemy (Beasts, Undead)'] });
    expect(names(ok(unpickChoice(old, NO_ROWS, { feature: enemy, option: 'Undead' })))).toEqual(['Favored Enemy (Beasts)']);
  });

  it('a pick taken back leaves what else a further entry lists', () => {
    const enemy = 'class:ranger:favored enemy';
    const data = sheet([{ name: 'Ranger', level: 6 }], { featuresAndTraits: ['Favored Enemy (Beasts)', { name: 'Favored Enemy (Undead, Drow raiders)', description: '' }] });
    expect(names(ok(unpickChoice(data, NO_ROWS, { feature: enemy, option: 'Beasts' })))).toEqual(['Favored Enemy (Undead)', 'Favored Enemy (Undead, Drow raiders)']);
    expect(names(ok(unpickChoice(data, NO_ROWS, { feature: enemy, option: 'Undead' })))).toEqual(['Favored Enemy (Beasts)', 'Favored Enemy (Drow raiders)']);
  });

  it('the names kept in the feature\'s own entry too, and a further pick keeps them', () => {
    const data = sheet([{ name: 'Ranger', level: 6 }], { featuresAndTraits: ['Favored Enemy (Humanoids: orcs, goblins)'] });
    const enemy = 'class:ranger:favored enemy';
    expect(view(data, enemy)).toMatchObject({ count: 2, open: 1, picked: [{ option: 'humanoids', detail: 'orcs, goblins' }] });
    expect(names(ok(pickChoice(data, NO_ROWS, { feature: enemy, option: 'Undead' })))).toEqual(['Favored Enemy (Humanoids: orcs, goblins, Undead)']);
  });
});

describe('every choice that writes its options as entries', () => {
  // A sheet that has each: its class (with the subclass) at 20, by the key's owner.
  const CLASS_OF: Record<string, { name: string; subclass?: string }> = { hunter: { name: 'Ranger', subclass: 'Hunter' }, champion: { name: 'Fighter', subclass: 'Champion' } };
  const keys = Object.entries(SRD_FEATURES).flatMap(([key, { choice }]) => (choice && (choice.write ?? 'entry') === 'entry' && choice.options.length > 1 ? [key] : []));

  it.each(keys)('%s: a changed pick leaves the new entry alone; a hand-listed option is picked', (key) => {
    const owner = key.split(':')[1];
    const choice = SRD_FEATURES[key].choice!;
    const data = sheet([{ level: 20, ...(CLASS_OF[owner] ?? { name: owner }) }], withBlast);
    // Two options that need no other pick.
    const [a, b] = choice.options.filter((o) => !o.prereq?.option).map((o) => o.name);
    const prefix = choice.prefix ?? '';
    const first = ok(pickChoice(data, NO_ROWS, { feature: key, option: a }));
    expect(names(first)).toEqual([`${prefix}${a}`]);
    const changed = ok(pickChoice(ok(unpickChoice(first, NO_ROWS, { feature: key, option: a })), NO_ROWS, { feature: key, option: b }));
    expect(names(changed)).toEqual([`${prefix}${b}`]);
    for (const name of [`${prefix}${b}`, b]) {
      const listed = sheetChoices({ ...data, featuresAndTraits: [{ name }] }, NO_ROWS).filter((v) => v.picked.some((p) => p.name === b));
      expect(listed).toHaveLength(1);
      expect((SRD_FEATURES[listed[0].feature].choice!.group ?? listed[0].feature)).toBe(choice.group ?? key);
    }
  });

  it('an instance choice\'s own prefix is read too', () => {
    const rows: MappingRow[] = [{ kind: 'class', owner: 'fighter', name: 'stances', mapping: { choice: { name: 'Stances', count: 1, options: [{ name: 'Stone' }, { name: 'Reed' }], prefix: 'Stance: ' } } }];
    const picked = ok(pickChoice(sheet([{ name: 'Fighter', level: 1 }]), rows, { feature: 'class:fighter:stances', option: 'Stone' }));
    expect(names(picked)).toEqual(['Stance: Stone']);
    expect(view({ ...picked, choices: [] }, 'class:fighter:stances', rows)!.picked).toMatchObject([{ option: 'stone' }]);
    expect(names(ok(unpickChoice(picked, rows, { feature: 'class:fighter:stances', option: 'Stone' })))).toEqual([]);
  });
});

describe('Uncanny Dodge, the rogue\'s and the Hunter\'s', () => {
  const DEFENSE = "subclass:hunter:superior hunter's defense";
  const hunter = { name: 'Ranger', subclass: 'Hunter', level: 15 };
  const halves = (data: unknown) => collectModifiers({ sheet: data }).filter((m) => m.modifier.kind === 'reaction' && m.modifier.reaction.do === 'halve').length;

  it('a Hunter who picked it has the reaction, as its entry or as a hand-listed one', () => {
    expect(halves(sheet([hunter]))).toBe(0);
    expect(halves(ok(pickChoice(sheet([hunter]), NO_ROWS, { feature: DEFENSE, option: 'Uncanny Dodge' })))).toBe(1);
    expect(halves(sheet([hunter], { featuresAndTraits: [{ name: 'Superior Hunter\u2019s Defense: Uncanny Dodge' }] }))).toBe(1);
  });

  it.each([
    ['with its origin', { name: 'Uncanny Dodge', origin: { kind: 'class', owner: 'Rogue', level: 5 } }],
    ['bare', { name: 'Uncanny Dodge' }],
  ])('a rogue\'s own, listed %s, is no pick and stays when the pick is changed', (_, own) => {
    const data = sheet([{ name: 'Rogue', level: 5 }, hunter], { featuresAndTraits: [own] });
    expect(view(data, DEFENSE)).toMatchObject({ open: 1, picked: [] });
    const picked = ok(pickChoice(data, NO_ROWS, { feature: DEFENSE, option: 'Uncanny Dodge' }));
    expect(halves(picked)).toBe(1);
    const changed = ok(pickChoice(ok(unpickChoice(picked, NO_ROWS, { feature: DEFENSE, option: 'Uncanny Dodge' })), NO_ROWS, { feature: DEFENSE, option: 'Evasion' }));
    expect(changed.featuresAndTraits).toMatchObject([own, { name: "Superior Hunter's Defense: Evasion" }]);
  });

  it('knows every SRD class feature that shares an option\'s name', () => {
    const options = new Set(Object.values(SRD_FEATURES).flatMap((m) => m.choice?.options.map((o) => o.name.toLowerCase()) ?? []));
    const shared = Object.keys(SRD_FEATURES).map((k) => k.split(':')).filter(([kind, owner, name]) => kind === 'class' && owner !== '*' && options.has(name));
    for (const [, owner, name] of shared) {
      if (!SRD_FEATURES[`class:${owner}:${name}`].level) continue; // the option's own mapping, keyed by its class
      expect(CLASS_OWN_FEATURES[name]?.[owner]).toBe(SRD_FEATURES[`class:${owner}:${name}`].level);
    }
    expect(shared.map(([, owner, name]) => `${owner}:${name}`)).toContain('rogue:uncanny dodge');
  });
});
