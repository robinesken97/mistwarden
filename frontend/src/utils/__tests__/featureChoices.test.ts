// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import { sheetChoices } from '@/utils/rules/effects';
import { addPicks, toChanges, withPicks, type FeaturePicks } from '@/utils/featureChoices';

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
    expect(made).toEqual({ sheet: wizard, changes: [] });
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
