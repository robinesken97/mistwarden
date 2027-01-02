// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import { levelUpChoices, sheetChoices } from '@/utils/rules/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { levelUp, type LibraryClass, type LibrarySubclass } from '@/utils/levelUp';
import { emptyBuilderState, previewBuild, type BuilderState } from '@/utils/characterBuilder';
import srd from '@/test/srdClasses.json';
import { addPicks, toChanges, leftOutNote, withPicks, withoutPicksOf, type FeaturePicks } from '@/utils/featureChoices';

const INVOCATIONS = 'class:warlock:eldritch invocations';
const warlock = () => ({ classes: [{ name: 'Warlock', level: 2 }], level: 2, featuresAndTraits: [{ name: 'Eldritch Invocations', description: '' }] });
const pick = (option: string) => ({ action: 'pick' as const, feature: INVOCATIONS, option });
const unpick = (option: string) => ({ action: 'unpick' as const, feature: INVOCATIONS, option });
const picked = (sheet: unknown) => sheetChoices(sheet, []).find((v) => v.feature === INVOCATIONS)?.picked.map((p) => p.name);

describe('picks kept for a save', () => {
  it('makes them on the sheet as the server will', () => {
    const made = withPicks(warlock(), [], addPicks({}, INVOCATIONS, [pick('Beast Speech')]));
    expect(picked(made.sheet)).toEqual(['Beast Speech']);
    expect(made.changes).toEqual([pick('Beast Speech')]);
  });

  it('drops a feature the sheet no longer takes (another class since)', () => {
    const wizard = { classes: [{ name: 'Wizard', level: 2 }], level: 2, featuresAndTraits: [] };
    const made = withPicks(wizard, [], addPicks({}, INVOCATIONS, [pick('Beast Speech')]));
    expect(made).toEqual({ sheet: wizard, changes: [], kept: {}, leftOut: ['Beast Speech is left out. The character has no Eldritch Invocations now.'] });
  });

  it('takes a pick back without sending either step', () => {
    let picks: FeaturePicks = addPicks({}, INVOCATIONS, [pick('Beast Speech'), pick('Devil\'s Sight')]);
    picks = addPicks(picks, INVOCATIONS, [unpick('Beast Speech')]);
    expect(withPicks(warlock(), [], picks).changes).toEqual([pick('Devil\'s Sight')]);
  });

  it('takes a spell picked through a choice back with its option', () => {
    const learn = { action: 'learn' as const, feature: 'x', option: 'Pact of the Tome', spell: { name: 'Light', level: 0, librarySpellId: 'light-id' } };
    const tome = { action: 'pick' as const, feature: 'x', option: 'Pact of the Tome' };
    expect(toChanges([learn])).toEqual([{ action: 'learn', feature: 'x', option: 'Pact of the Tome', spellId: 'light-id' }]);
    expect(addPicks({ x: [tome, learn] }, 'x', [{ action: 'unpick', feature: 'x', option: 'Pact of the Tome' }])).toEqual({ x: [] });
  });
});

it('asks a Hunter for the prey at 3rd level and writes the pick as the sheet lists it', () => {
  const hunter = { classes: [{ name: 'Ranger', level: 3, subclass: 'Hunter' }], level: 3, featuresAndTraits: [{ name: "Hunter's Prey", description: '' }] };
  const made = withPicks(hunter, [], { 'subclass:hunter:hunter\'s prey': [{ action: 'pick', feature: "subclass:hunter:hunter's prey", option: 'Colossus Slayer' }] });
  expect(made.changes).toHaveLength(1);
  expect(JSON.stringify((made.sheet as { featuresAndTraits: unknown }).featuresAndTraits)).toContain("Hunter's Prey: Colossus Slayer");
});

describe('picks that no longer all fit', () => {
  const PACT = 'class:warlock:pact boon';
  const at = (level: number, cantrips = ['Eldritch Blast']) => ({ classes: [{ name: 'Warlock', level }], level, featuresAndTraits: [], spellcasting: { cantrips, spells: [] } });
  const tome = { action: 'pick' as const, feature: PACT, option: 'Pact of the Tome' };

  it('makes an invocation touched before the pact it needs, which then lacks nothing', () => {
    const picks = { [INVOCATIONS]: [pick('Beast Speech'), pick('Book of Ancient Secrets')], [PACT]: [tome] };
    const made = withPicks(at(3), [], picks);
    expect(made.leftOut).toEqual([]);
    expect(made.changes).toEqual([pick('Beast Speech'), pick('Book of Ancient Secrets'), tome]);
    expect(sheetChoices(made.sheet, []).flatMap((v) => v.picked.flatMap((p) => p.unmet ?? []))).toEqual([]);
    expect(picked(made.sheet)).toEqual(['Beast Speech', 'Book of Ancient Secrets']);
  });

  it('keeps a pick past the count or without its level, and names what the level has no choice for', () => {
    const picks = { [INVOCATIONS]: [pick('Beast Speech'), pick("Devil's Sight"), pick('Mire the Mind')], [PACT]: [tome] };
    expect(withPicks(at(5), [], picks).leftOut).toEqual([]);
    const made = withPicks(at(2), [], picks);
    expect(made.changes).toEqual([pick('Beast Speech'), pick("Devil's Sight"), pick('Mire the Mind')]);
    expect(made.leftOut).toEqual(['Pact of the Tome is left out. The character has no Pact Boon now.']);
    expect(made.kept).toEqual({ [INVOCATIONS]: [pick('Beast Speech'), pick("Devil's Sight"), pick('Mire the Mind')] });
    expect(sheetChoices(made.sheet, []).find((v) => v.feature === INVOCATIONS)).toMatchObject({ over: 1, picked: [{}, {}, { unmet: ['level 5'] }] });
  });

  it('keeps Agonizing Blast once Eldritch Blast is gone, with what it lacks', () => {
    const picks = { [INVOCATIONS]: [pick('Agonizing Blast'), pick('Beast Speech')] };
    const made = withPicks(at(2, []), [], picks);
    expect(made.leftOut).toEqual([]);
    expect(sheetChoices(made.sheet, []).find((v) => v.feature === INVOCATIONS)!.picked).toEqual([{ option: 'agonizing blast', name: 'Agonizing Blast', unmet: ['Eldritch Blast'] }, { option: 'beast speech', name: 'Beast Speech' }]);
  });

  it('drops the old class\'s picks and no others', () => {
    const picks = { [INVOCATIONS]: [pick('Beast Speech')], 'subclass:hunter:multiattack': [], 'species:dragonborn:draconic ancestry': [] };
    expect(Object.keys(withoutPicksOf(picks, 'class', 'subclass'))).toEqual(['species:dragonborn:draconic ancestry']);
  });
});

describe('leftOutNote', () => {
  it('names what is left out in one line and keeps a kept pick’s own words', () => {
    expect(leftOutNote([])).toBeUndefined();
    expect(leftOutNote(['Mire the Mind is left out. Mire the Mind needs level 5.', 'Archery is kept. It cannot be replaced now.', 'Pact of the Tome is left out. The character has no Pact Boon now.']))
      .toBe('Left out, they no longer fit: Mire the Mind, Pact of the Tome. Archery is kept. It cannot be replaced now.');
  });
});

// The Hunter's lists come with the subclass's levels, at a level-up and for a character built higher, multiclass too.
describe('the Hunter\'s lists', () => {
  const ranger = (srd as unknown as LibraryClass[]).find((c) => c.name === 'Ranger')!;
  const hunter = (srd as unknown as Array<{ name: string; subclasses: LibrarySubclass[] }>).find((c) => c.name === 'Ranger')!.subclasses[0];
  const at = (level: number, other: number) => ({
    race: 'Human', class: 'Ranger', level: level + other, proficiencyBonus: 2, featuresAndTraits: [],
    classes: [{ name: 'Ranger', level, subclass: 'Hunter' }, ...(other ? [{ name: 'Fighter', level: other }] : [])],
    hp: { current: 20, maximum: 20, temporary: 0 }, hitDice: [{ class: 'Ranger', die: 'd10', maximum: level, remaining: level }],
    stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 14, modifier: 2 }])),
  }) as unknown as FifthEditionCharacterData;

  it.each([[2, 0, "Hunter's Prey"], [6, 0, 'Defensive Tactics'], [10, 0, 'Multiattack'], [14, 0, "Superior Hunter's Defense"], [6, 3, 'Defensive Tactics'], [10, 5, 'Multiattack']])(
    'offers it on leaving ranger %i beside %i fighter levels', (level, other, name) => {
      const before = at(level, other);
      const after = levelUp(before, { cls: ranger, subclasses: [hunter], subclass: hunter, hp: 'average' }).sheet;
      const opened = levelUpChoices(before, after, []).map((o) => o.feature);
      expect(sheetChoices(after, []).filter((v) => opened.includes(v.feature)).map((v) => v.name)).toContain(name);
    });

  it('offers every list to a Hunter built at 15th level', () => {
    const state = { ...emptyBuilderState(), name: 'Rhea', cls: { name: 'Ranger', id: 'r', level: 15, hitDie: 10, subclass: 'Hunter' } } as BuilderState;
    const { sheet } = previewBuild(state, { cls: ranger, subclass: hunter, library: [ranger] });
    expect(sheetChoices(sheet!, []).map((v) => v.name)).toEqual(expect.arrayContaining(["Hunter's Prey", 'Defensive Tactics', 'Multiattack', "Superior Hunter's Defense"]));
  });
});
