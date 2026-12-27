// Added for Mistwarden on 2026-12-13.
/** DIE: a feature's dice actions (rules/fifthEdition.ts DieAction), what pays for them, the cantrips that give a die, and the roll menu's rows for them. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { dieActionSides, grantedDieFits, readDieAction, readGrantedDice, srdFeatureBlocks, type DieAction } from '../rules/fifthEdition';
import { SRD_FEATURES, srdMappingByName, dieChoices, dieChoiceText, dieCostAfter, mappedEntry, spellDie } from '../rules/effects';
import { dieHints, dieRollKind, dieRows } from '../featureBlocks';
import { collectSheetFeatures, readFeatureEntries } from '../featureEntries';

const pool = (used = 0) => ({ max: 4, used, recharge: 'short' as const });
const luck: DieAction = { do: 'add', on: ['check', 'save'], die: 10, whose: 'own' };

function sheet(features: unknown[], over: Record<string, unknown> = {}) {
  return { classes: [{ name: 'Bard', level: 5 }], featuresAndTraits: features, ...over } as unknown as FifthEditionCharacterData;
}

describe('reading a dice action', () => {
  it('keeps what it names and drops what it does not', () => {
    expect(readDieAction({ ...luck, junk: 1 })).toEqual(luck);
    expect(readDieAction({ do: 'reduce', on: ['attack', 'attack', 'x'], die: { class: 'bard', steps: [{ level: 1, value: 6 }] }, whose: 'other', from: ' Bardic Inspiration ', amount: 2 }))
      .toEqual({ do: 'reduce', on: ['attack'], die: { class: 'bard', steps: [{ level: 1, value: 6 }] }, whose: 'other', from: 'Bardic Inspiration', amount: 2 });
  });

  it('refuses a die that is not offered, no die where one is rolled, and a d20 set for anything but your own check or save', () => {
    expect(readDieAction({ ...luck, die: 7 })).toBeUndefined();
    expect(readDieAction({ ...luck, die: undefined })).toBeUndefined();
    expect(readDieAction({ ...luck, on: [] })).toBeUndefined();
    expect(readDieAction({ do: 'set20', on: ['check'], whose: 'own' })).toEqual({ do: 'set20', on: ['check'], whose: 'own' });
    expect(readDieAction({ do: 'set20', on: ['attack'], whose: 'own' })).toBeUndefined();
    expect(readDieAction({ do: 'set20', on: ['check'], whose: 'other' })).toBeUndefined();
    expect(readDieAction({ do: 'set20', on: ['check'], whose: 'own', die: 4 })).toBeUndefined();
    expect(readDieAction({ do: 'add', on: ['check'], die: 4, whose: 'own', amount: 0 })).toEqual({ do: 'add', on: ['check'], die: 4, whose: 'own' });
  });

  it('is read off a feature entry, so a save writes it back', () => {
    const [entry] = readFeatureEntries([{ name: 'Edge', die: luck }]);
    expect(entry.die).toEqual(luck);
    expect(readFeatureEntries([{ name: 'Edge', die: { ...luck, die: 7 } }])[0].die).toBeUndefined();
  });

  it('sizes the die by the class level, and none below it', () => {
    const cutting = SRD_FEATURES['subclass:college of lore:cutting words'].die!;
    expect(dieActionSides(cutting, sheet([]))).toBe(8);
    expect(dieActionSides(cutting, sheet([], { classes: [{ name: 'Bard', level: 10 }] }))).toBe(10);
    expect(dieActionSides(cutting, sheet([], { classes: [{ name: 'Fighter', level: 10 }] }))).toBeUndefined();
  });
});

describe('what a dice action costs', () => {
  const entries = (...f: unknown[]) => collectSheetFeatures(sheet(f));

  it('takes a use of the feature itself, and refuses with none left', () => {
    const features = entries({ name: 'Edge', die: luck, uses: { max: 1, used: 0, recharge: 'short' } });
    const charged = dieCostAfter(features, 0, sheet([]));
    expect('features' in charged && charged.features[0].uses?.used).toBe(1);
    expect(dieCostAfter('features' in charged ? charged.features : features, 0, sheet([]))).toEqual({ problem: 'No uses of Edge left' });
  });

  it('takes points from its pool, the amount it names or 1, and refuses with too few', () => {
    const features = entries({ name: 'Dice Pool', die: { ...luck, amount: 3 }, pool: pool(1) }, { name: 'Other', die: luck, pool: pool(4) });
    expect(dieCostAfter(features, 0, sheet([]))).toEqual({ features: expect.any(Array) });
    expect(dieCostAfter(features, 0, sheet([]))).toMatchObject({ features: [{ pool: { used: 4 } }, {}] });
    expect(dieCostAfter(features, 1, sheet([]))).toEqual({ problem: 'Other has 0 left, and this costs 1' });
    expect(dieCostAfter(entries({ name: 'Dice Pool', die: { ...luck, amount: 3 }, pool: pool(2) }), 0, sheet([]))).toEqual({ problem: 'Dice Pool has 2 left, and this costs 3' });
  });

  it('takes a use of the feature `from` names, found by its base name, and refuses where it is missing or counts nothing', () => {
    const peerless: DieAction = { ...luck, die: 6, from: 'Bardic Inspiration' };
    const ok = entries({ name: 'Peerless Skill', die: peerless }, { name: 'Bardic Inspiration (Lia)', uses: { max: 3, used: 1, recharge: 'long' } });
    expect(dieCostAfter(ok, 0, sheet([]))).toMatchObject({ features: [{}, { uses: { used: 2 } }] });
    expect(dieCostAfter(entries({ name: 'Peerless Skill', die: peerless }), 0, sheet([]))).toEqual({ problem: 'Bardic Inspiration is not on the sheet' });
    expect(dieCostAfter(entries({ name: 'Peerless Skill', die: peerless }, { name: 'Bardic Inspiration' }), 0, sheet([]))).toEqual({ problem: 'Bardic Inspiration counts no uses' });
  });

  it('costs nothing for a feature that counts neither', () => {
    expect(dieCostAfter(entries({ name: 'Edge', die: luck }), 0, sheet([]))).toEqual({ features: [{ name: 'Edge', description: '', die: luck }] });
  });

  it('names a feature with no action', () => {
    expect(dieCostAfter(entries({ name: 'Plain' }), 0, sheet([]))).toEqual({ problem: 'Plain rolls no die' });
  });
});

describe('choices for a roll', () => {
  const s = sheet([
    { name: 'Edge', die: luck, uses: { max: 1, used: 0, recharge: 'short' } },
    { name: 'Spent', die: luck, uses: { max: 1, used: 1, recharge: 'short' } },
    { name: 'Cutting', die: { do: 'reduce', on: ['attack', 'damage'], die: 6, whose: 'other' } },
    { name: 'Twenty', die: { do: 'set20', on: ['check'], whose: 'own' }, uses: { max: 1, used: 0, recharge: 'short' } },
    { name: 'Plain' },
  ]);

  it('lists your own actions that fit the roll, with what they roll and what is left, and why one cannot be used', () => {
    expect(dieChoices(s, 'save', 'own')).toMatchObject([{ index: 0, name: 'Edge', sides: 10, left: 1 }, { index: 1, name: 'Spent', left: 0, problem: 'No uses of Spent left' }]);
    expect(dieChoices(s, 'check', 'own').map((c) => c.name)).toEqual(['Edge', 'Spent', 'Twenty']);
    expect(dieChoices(s, 'attack', 'own')).toEqual([]);
    expect(dieChoices(s, null, 'own')).toEqual([]);
  });

  it('keeps another creature\'s roll apart from your own', () => {
    expect(dieChoices(s, 'attack', 'other').map((c) => c.name)).toEqual(['Cutting']);
    expect(dieChoices(s, 'check', 'other')).toEqual([]);
  });

  it('says what each does in a line', () => {
    const [edge] = dieChoices(s, 'check', 'own');
    expect(dieChoiceText(edge)).toBe('Add d10 to the roll');
    expect(dieChoiceText(dieChoices(s, 'attack', 'other')[0])).toBe('Subtract d6 from the roll');
    expect(dieChoiceText(dieChoices(s, 'check', 'own')[2])).toBe('The d20 counts as 20');
  });

  it('says a die the level does not give', () => {
    const lore = sheet([{ name: 'Cutting Words', ...srdFeatureBlocks('Cutting Words'), }, { name: 'Bardic Inspiration', uses: { max: 3, used: 0, recharge: 'long' } }], { classes: [{ name: 'Fighter', level: 3 }] });
    expect(dieChoices(lore, 'attack', 'other')).toMatchObject([{ name: 'Cutting Words', problem: 'Cutting Words gives no die at this level' }]);
  });
});

describe('a flat number, a take-back of disadvantage, and rolls of either', () => {
  const flat: DieAction = { do: 'add', on: ['attack'], flat: 10, whose: 'own', from: 'Spark' };
  const spark = (used = 0) => ({ name: 'Spark', pool: { max: 5, used, recharge: 'short' } });

  it('reads one of a die or a number, picks of a number alone, feet for another\'s roll alone', () => {
    expect(readDieAction({ ...flat, picks: 3 })).toEqual({ ...flat, picks: 3 });
    expect(readDieAction({ ...flat, whose: 'any', feet: 30, flat: { ability: 'int', min: 1 } })).toMatchObject({ whose: 'any', feet: 30, flat: { ability: 'int', min: 1 } });
    expect(readDieAction({ ...flat, die: 6 })).toBeUndefined();
    expect(readDieAction({ ...luck, picks: 3 })).not.toHaveProperty('picks');
    expect(readDieAction({ ...flat, feet: 30 })).not.toHaveProperty('feet');
    expect(readDieAction({ do: 'straight', on: ['attack', 'save'], whose: 'any', feet: 60 })).toEqual({ do: 'straight', on: ['attack', 'save'], whose: 'any', feet: 60 });
    expect(readDieAction({ do: 'straight', on: ['damage'], whose: 'own' })).toBeUndefined();
  });

  it('is offered as often as its points last, each pick paid for; a use of its own pays for all', () => {
    const s = sheet([{ name: 'Aim', die: { ...flat, flat: 2, picks: 3 } }, spark(3)]);
    const [aim] = dieChoices(s, 'attack', 'own');
    expect(aim).toMatchObject({ flat: 2, picks: 2, left: 2 });
    expect(dieChoiceText(aim)).toBe('Add 2 to the roll, up to 2 times');
    const all = collectSheetFeatures(s);
    expect(dieCostAfter(all, 0, s, 2)).toMatchObject({ features: [{}, { pool: { used: 5 } }] });
    expect(dieCostAfter(all, 0, s, 3)).toHaveProperty('problem');
    const own = sheet([{ name: 'Face', die: { do: 'add', on: ['save'], flat: 1, picks: 5, whose: 'own' }, uses: { max: 1, used: 0, recharge: 'short' } }]);
    expect(dieChoices(own, 'save', 'own')[0].picks).toBe(5);
    expect(dieCostAfter(collectSheetFeatures(own), 0, own, 5)).toMatchObject({ features: [{ uses: { used: 1 } }] });
  });

  it('fits one\'s own roll and another\'s where it is for either, and is not offered while it adds nothing', () => {
    const s = sheet([{ name: 'Wit', die: { do: 'add', on: ['check'], flat: { ability: 'int' }, whose: 'any' } }], { stats: { intelligence: { score: 16, modifier: 3 } } });
    expect(dieChoices(s, 'check', 'own')).toMatchObject([{ flat: 3 }]);
    expect(dieChoices(s, 'check', 'other')).toMatchObject([{ flat: 3 }]);
    expect(dieChoices({ ...s, stats: { intelligence: { score: 8, modifier: -1 } } }, 'check', 'own')[0].problem).toBe('Wit adds nothing now');
  });

  it('stands in the roll menu once per pick, and names what `straight` does', () => {
    const s = sheet([{ name: 'Aim', die: { ...flat, flat: 2, picks: 3 } }, { name: 'Calm', die: { do: 'straight', on: ['attack'], whose: 'own' } }, spark(3)]);
    expect(dieRows(s, 'attack', '1d20+5').map((r) => [r.key, r.label])).toEqual([['die-0-1', 'Add 2 (Aim, 2 left)'], ['die-0-2', 'Add 4 (Aim, 2 left)'], ['die-1', 'No disadvantage, the first d20 counts (Calm)']]);
  });
});

describe('the SRD mappings', () => {
  it('Stroke of Luck counts a check\'s d20 as 20, once until a short rest, from the 20th level', () => {
    const m = SRD_FEATURES['class:rogue:stroke of luck'];
    expect(m).toMatchObject({ level: 20, uses: { max: 1, recharge: 'short' }, die: { do: 'set20', on: ['check'], whose: 'own' } });
    expect(srdFeatureBlocks('Stroke of Luck')?.die).toEqual(m.die);
  });

  it('Dark One\'s Own Luck adds a d10 to a check or a save once until a short rest, under any subclass name', () => {
    expect(srdFeatureBlocks("Dark One's Own Luck")).toEqual({ die: luck });
    const entry = mappedEntry({ name: "Dark One's Own Luck", description: '' }, { kind: 'subclass', owner: 'Fiend' }, [], sheet([]));
    expect(entry).toMatchObject({ uses: { max: 1, used: 0, recharge: 'short' }, die: luck, blocksMode: { die: 'computed', uses: 'computed' } });
  });

  it('is found by its name with a curly apostrophe too', () => {
    expect(srdMappingByName('Dark One\u2019s Own Luck')?.key).toBe("subclass:*:dark one's own luck");
  });

  it('Peerless Skill adds and Cutting Words subtracts a Bardic Inspiration die, each charged by a use of Bardic Inspiration', () => {
    const lore = sheet([{ name: 'Peerless Skill', ...srdFeatureBlocks('Peerless Skill') }, { name: 'Cutting Words', ...srdFeatureBlocks('Cutting Words') }, { name: 'Bardic Inspiration', uses: { max: 2, used: 0, recharge: 'long' } }]);
    expect(dieChoices(lore, 'check', 'own')).toMatchObject([{ name: 'Peerless Skill', sides: 8, left: 2 }]);
    expect(dieChoices(lore, 'damage', 'other')).toMatchObject([{ name: 'Cutting Words', sides: 8, left: 2 }]);
  });

  it('Indomitable rerolls a save and the new roll counts, with uses by the fighter level, and no extra d20', () => {
    expect(srdFeatureBlocks('Indomitable')).toEqual({ die: { do: 'reroll', on: ['save'], whose: 'own' } });
    expect(readDieAction({ do: 'reroll', on: ['save', 'attack'], whose: 'own' })).toEqual({ do: 'reroll', on: ['save', 'attack'], whose: 'own' });
    expect(readDieAction({ do: 'reroll', on: ['damage'], whose: 'own' })).toBeUndefined();
    expect(readDieAction({ do: 'reroll', on: ['save'], whose: 'other' })).toBeUndefined();
    expect(readDieAction({ do: 'reroll', on: ['save'], whose: 'own', die: 6 })).toBeUndefined();
    expect(SRD_FEATURES['class:fighter:indomitable'].uses).toMatchObject({ recharge: 'long' });
  });
});

describe('cantrips that give a die', () => {
  it('Guidance gives a d4 for a check and Resistance a d4 for a save, by name in any case', () => {
    expect(spellDie(' guidance ')).toEqual({ name: 'Guidance', die: 4, on: ['check'] });
    expect(spellDie('RESISTANCE')).toEqual({ name: 'Resistance', die: 4, on: ['save'] });
    expect(spellDie('Bless')).toBeUndefined();
  });

  it('a granted die names the rolls it fits, and keeps them on the sheet', () => {
    const held = readGrantedDice({ grantedDice: [{ die: 4, from: 'Lia', featureName: 'Guidance', on: ['check', 'check', 'x'] }, { die: 6, from: 'Lia', featureName: 'Bardic Inspiration' }, { die: 4, from: 'Lia', featureName: 'Bad', on: ['x'] }] });
    expect(held).toEqual([{ die: 4, from: 'Lia', featureName: 'Guidance', on: ['check'] }, { die: 6, from: 'Lia', featureName: 'Bardic Inspiration' }, { die: 4, from: 'Lia', featureName: 'Bad' }]);
    expect(grantedDieFits(held[0], 'check')).toBe(true);
    expect(grantedDieFits(held[0], 'save')).toBe(false);
    expect(grantedDieFits(held[0], null)).toBe(false);
    expect(grantedDieFits(held[1], 'attack')).toBe(true);
  });
});

describe('the roll menu\'s rows', () => {
  const s = sheet([
    { name: 'Edge', die: luck, uses: { max: 2, used: 0, recharge: 'short' } },
    { name: 'Spent', die: { ...luck, on: ['save'] }, uses: { max: 1, used: 1, recharge: 'short' } },
    { name: 'Twenty', die: { do: 'set20', on: ['check'], whose: 'own' }, uses: { max: 1, used: 0, recharge: 'short' } },
    { name: 'Cutting', die: { do: 'reduce', on: ['check'], die: 6, whose: 'other' } },
    { name: 'Spare Roll', uses: { max: 2, used: 1, recharge: 'long' }, reroll: { type: 'extraD20', on: ['check', 'save'] } },
    { name: 'Again', uses: { max: 1, used: 0, recharge: 'long' }, die: { do: 'reroll', on: ['save'], whose: 'own' } },
  ], { grantedDice: [{ die: 4, from: 'Lia', featureName: 'Guidance', on: ['check'] }, { die: 6, from: 'Lia', featureName: 'Bardic Inspiration' }] });

  it('reads the kind of a roll off its purpose, an initiative roll being a check', () => {
    expect(['Athletics Check', 'Dexterity Save', 'Longsword Attack', 'Longsword Damage', 'Sera Initiative', 'Initiative (Advantage)', 'Hit Die', 'Roll'].map(dieRollKind)).toEqual(['check', 'save', 'attack', 'damage', 'check', 'check', null, null]);
  });

  it('lists, for a plain d20 check, your actions that can be used, the granted dice that fit and the extra d20', () => {
    expect(dieRows(s, 'check', '1d20+5').map((r) => [r.key, r.label])).toEqual([
      ['die-0', 'Add d10 (Edge, 2 left)'],
      ['die-2', 'The d20 counts as 20 (Twenty, 1 left)'],
      ['granted-0', 'Add d4 (Guidance from Lia)'],
      ['granted-1', 'Add d6 (Bardic Inspiration from Lia)'],
      ['extra-4', 'Extra d20 (Spare Roll, 1 left)'],
    ]);
  });

  it('keeps the d20 that counts as 20 and the extra d20 for a plain d20 test, and the extra d20 away from damage', () => {
    expect(dieRows(s, 'check', '2d20kh1+5').map((r) => r.key)).toEqual(['die-0', 'granted-0', 'granted-1', 'extra-4']);
    expect(dieRows(s, 'check', '1d8+5').map((r) => r.key)).toEqual(['die-0', 'granted-0', 'granted-1']);
    expect(dieRows(s, 'damage', '1d8+3').map((r) => r.key)).toEqual(['granted-1']);
  });

  it('offers a reroll for a save with a d20 test, and says what it does', () => {
    expect(dieRows(s, 'save', '1d20+3').map((r) => [r.key, r.label])).toEqual([['die-0', 'Add d10 (Edge, 2 left)'], ['die-5', 'Roll a failed save again (Again, 1 left)'], ['granted-1', 'Add d6 (Bardic Inspiration from Lia)'], ['extra-4', 'Extra d20 (Spare Roll, 1 left)']]);
    expect(dieRows(s, 'save', '1d8').map((r) => r.key)).toEqual(['die-0', 'granted-1']);
    expect(dieHints(s, 'save')[1]).toBe('Again: Roll a failed save again, the new roll counts (1 left)');
  });

  it('lists nothing for a roll of no kind or one nothing fits, and none of another creature\'s actions', () => {
    expect(dieRows(s, null, '1d20+5')).toEqual([]);
    expect(dieRows(s, 'attack', '1d20+5').map((r) => r.key)).toEqual(['granted-1']);
  });

  it('says what each does in a hint for a table that counts nothing itself', () => {
    expect(dieHints(s, 'check')).toEqual([
      'Edge: Add d10 to the roll (2 left)', 'Twenty: The d20 counts as 20 (1 left)',
      'Guidance from Lia: Add d4 to the roll', 'Bardic Inspiration from Lia: Add d6 to the roll', 'Spare Roll: Roll an extra d20 (1 left)',
    ]);
    expect(dieHints(s, 'attack')).toEqual(['Bardic Inspiration from Lia: Add d6 to the roll']);
    expect(dieHints(s, 'damage')).toEqual(['Bardic Inspiration from Lia: Add d6 to the roll']);
    expect(dieHints(s, null)).toEqual([]);
  });
});
