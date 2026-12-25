// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import { sheetChoices } from '@/utils/rules/effects';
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

  it('makes an invocation touched before the pact it needs', () => {
    const picks = { [INVOCATIONS]: [pick('Beast Speech'), pick('Book of Ancient Secrets')], [PACT]: [tome] };
    const made = withPicks(at(3), [], picks);
    expect(made.leftOut).toEqual([]);
    // Sent in the order the server can make them.
    expect(made.changes).toEqual([pick('Beast Speech'), tome, pick('Book of Ancient Secrets')]);
    expect(picked(made.sheet)).toEqual(['Beast Speech', 'Book of Ancient Secrets']);
  });

  it('keeps what fits at a lower level and names the rest; a further pick forgets the rest', () => {
    const picks = { [INVOCATIONS]: [pick('Beast Speech'), pick("Devil's Sight"), pick('Mire the Mind')], [PACT]: [tome] };
    expect(withPicks(at(5), [], picks).leftOut).toEqual([]);
    const made = withPicks(at(2), [], picks);
    expect(made.changes).toEqual([pick('Beast Speech'), pick("Devil's Sight")]);
    expect(made.leftOut).toEqual(['Mire the Mind is left out. Mire the Mind needs level 5.', 'Pact of the Tome is left out. The character has no Pact Boon now.']);
    expect(made.kept).toEqual({ [INVOCATIONS]: [pick('Beast Speech'), pick("Devil's Sight")] });
  });

  it('leaves out Agonizing Blast alone once Eldritch Blast is gone', () => {
    const picks = { [INVOCATIONS]: [pick('Agonizing Blast'), pick('Beast Speech')] };
    const made = withPicks(at(2, []), [], picks);
    expect(made.changes).toEqual([pick('Beast Speech')]);
    expect(made.leftOut).toEqual(['Agonizing Blast is left out. Agonizing Blast needs Eldritch Blast.']);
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
