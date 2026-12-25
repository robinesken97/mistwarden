// Added for Mistwarden on 2026-12-11.
/**
 * The species, background and feat reader (services/optionMarkdown.ts) on
 * the layouts books use, with text written for these tests.
 */

import { readOptionMarkdown, SKIPPED_FEAT_LIST, SKIPPED_NOT_BACKGROUND, SKIPPED_NOT_SPECIES } from '../optionMarkdown';
import { CreateBackgroundSchema, CreateFeatSchema, CreateSpeciesSchema } from '../../validators/characterOptions';
import { HeadingNotFoundError } from '../statblockMarkdown';

const entries = (rows: ReturnType<typeof readOptionMarkdown>) => rows.flatMap((r) => (r.status === 'entry' ? [r] : []));

describe('backgrounds', () => {
  const file = [
    '# Chapter 4: Origins',
    '',
    '## Backgrounds',
    '',
    '### Lamplighter',
    '- **Skill Proficiencies:** Perception, Stealth',
    '- **Tool Proficiencies:** Tinker\'s tools',
    '- **Languages:** One of your choice',
    '- **Equipment:** A long pole, a tinderbox, and a pouch containing 10 gp',
    '- **Feature: Night Rounds:** You know every lane after dark.',
    '',
    'You kept the lamps of a river town burning.',
    '',
    '## Background: Ferryhand',
    '',
    'You worked the crossings.',
    '',
    '**Skill Proficiencies:** Athletics and one of your choice',
    '',
    '**Equipment:** A coil of rope with which you tie',
    '',
    'knots, and a pouch containing 5 gp',
    '',
    '**Feat:** Something',
    '',
    '### Feature: Safe Passage',
    '',
    'Boats take you across for free.',
    '',
    '### Suggested Characteristics',
    '',
    'Ferryhands are calm.',
  ].join('\n');

  it('reads list fields, a feature field, paragraph fields and a feature heading', () => {
    const rows = readOptionMarkdown('background', file);
    const [lamp, ferry] = entries(rows).map((e) => ({ ...e, entry: CreateBackgroundSchema.parse(e.entry) }));
    expect(lamp.name).toBe('Lamplighter');
    expect(lamp.line).toBe(5);
    expect(lamp.entry.data).toMatchObject({
      skills: ['Perception', 'Stealth'], tools: ["Tinker's tools"], languageChoices: 1, gold: 10, feature: 'Night Rounds',
      equipment: ['A long pole', 'A tinderbox', 'A pouch containing 10 gp'],
    });
    expect(lamp.entry.featureTexts).toEqual({ 'Night Rounds': 'You know every lane after dark.' });
    expect(lamp.entry.description).toBe('You kept the lamps of a river town burning.');

    expect(ferry.name).toBe('Ferryhand');
    expect(ferry.entry.data.skills).toEqual(['Athletics']);
    expect(ferry.entry.data.skillChoices).toEqual({ count: 1 });
    // A value a scan wrapped into a paragraph of its own runs on.
    expect(ferry.entry.data.equipment).toEqual(['A coil of rope with which you tie knots', 'A pouch containing 5 gp']);
    expect(ferry.entry.data.feature).toBe('Safe Passage');
    expect(ferry.entry.featureTexts).toEqual({ 'Safe Passage': 'Boats take you across for free.' });
    expect(ferry.entry.description).toContain('Suggested Characteristics');
    expect(ferry.warnings).toEqual(['Field "Feat" has no place in a background: not stored']);
    expect(rows.filter((r) => r.status === 'skipped').map((r) => [r.name, r.status === 'skipped' && r.reason])).toEqual([
      ['Chapter 4: Origins', SKIPPED_NOT_BACKGROUND],
      ['Backgrounds', SKIPPED_NOT_BACKGROUND],
    ]);
  });
});

describe('species', () => {
  it('reads bold list traits, numbers and subspecies', () => {
    const file = [
      '### Mossfolk',
      'Small people of the bogs.',
      '#### Mossfolk Traits',
      'Your mossfolk character has these traits.',
      '',
      '- **Ability Score Increase.** Your Wisdom score increases by 2.',
      '- **Age.** Mossfolk live a century.',
      '- **Size.** Mossfolk stand about 3 feet tall. Your size is Small.',
      '- **Speed.** Your base walking speed is 25 feet.',
      '- **Darkvision.** You see in dim light within 60 feet of you.',
      '- **Damp Skin.** You resist fire.',
      '- **Languages.** You can speak, read, and write Common and Sylvan.',
      '',
      '##### Reed Mossfolk',
      'Reed mossfolk are tall for their kind.',
      '- **Ability Score Increase.** Your Dexterity score increases by 1.',
      '- **Reed Step.** You move through reeds freely.',
    ].join('\n');
    const [moss] = entries(readOptionMarkdown('species', file));
    const entry = CreateSpeciesSchema.parse(moss.entry);
    expect(entry.name).toBe('Mossfolk');
    expect(entry.data).toMatchObject({
      size: 'Small', speed: 25, darkvision: 60, abilityBonuses: [{ ability: 'wisdom', value: 2 }],
      languages: ['Common', 'Sylvan'], traits: ['Darkvision', 'Damp Skin'],
    });
    expect(entry.data.subspecies).toEqual([expect.objectContaining({ name: 'Reed Mossfolk', abilityBonuses: [{ ability: 'dexterity', value: 1 }], traits: ['Reed Step'] })]);
    expect(entry.featureTexts['Reed Mossfolk']).toBe('Reed mossfolk are tall for their kind.');
    expect(entry.description).toContain('Small people of the bogs.');
    expect(entry.description).toContain('Mossfolk live a century.');
  });

  it("stores a subspecies' own darkvision, under either name, and none where it has none", () => {
    const file = [
      '### Mossfolk',
      '#### Mossfolk Traits',
      '- **Darkvision.** You see in dim light within 60 feet of you.',
      '##### Deep Mossfolk',
      '- **Superior Darkvision.** Your darkvision has a radius of 120 feet.',
      '##### Reed Mossfolk',
      '- **Reed Step.** You move through reeds freely.',
    ].join('\n');
    const [moss] = entries(readOptionMarkdown('species', file));
    const { data } = CreateSpeciesSchema.parse(moss.entry);
    expect([data.darkvision, ...data.subspecies.map((s) => s.darkvision)]).toEqual([60, 120, undefined]);
  });

  it('reads a traits heading at the species\' own level, unbolded traits, and a table below the traits as text', () => {
    const file = [
      '## Choosing a People',
      '### Common Traits',
      'Every people has traits.',
      '### Cinderkin',
      'Born of the hearth.',
      '### Cinderkin Names',
      'Ash, Ember.',
      '### Cinderkin Traits',
      '',
      'Ability Score Increase. Your Constitution score increases by 2, and one other ability score of your choice increases by 1.',
      '',
      'Speed. Your base walking speed is 30 feet.',
      '',
      '**Hearth Gift.** Choose a hearth below.',
      '',
      '#### Hearths',
      '| Hearth | Damage |',
      '|---|---|',
      '| Oak | Fire |',
      '',
      '**Warm Hands.** Your touch is warm.',
    ].join('\n');
    const rows = readOptionMarkdown('species', file);
    const found = entries(rows);
    expect(found.map((e) => e.name)).toEqual(['Cinderkin']);
    const entry = CreateSpeciesSchema.parse(found[0].entry);
    expect(entry.data).toMatchObject({ speed: 30, abilityBonuses: [{ ability: 'constitution', value: 2 }], abilityChoices: 1, traits: ['Hearth Gift', 'Warm Hands'], subspecies: [] });
    expect(entry.featureTexts['Hearth Gift']).toContain('| Oak | Fire |');
    expect(entry.description).toContain('Ash, Ember.');
    expect(rows.filter((r) => r.status === 'skipped').map((r) => r.status === 'skipped' && r.reason)).toEqual([SKIPPED_NOT_SPECIES, SKIPPED_NOT_SPECIES]);
  });

  it('reads bonuses the player places as +2 and +1 or as three +1s, without a warning', () => {
    const file = [
      '## Lamplit',
      'Folk of the lamps.',
      '### Lamplit Traits',
      '**Ability Score Increase.** Raise one score by 2 and another by 1, or raise three scores by 1.',
      '**Speed.** Your base walking speed is 30 feet.',
      '**Glow.** You shed dim light.',
    ].join('\n');
    const rows = readOptionMarkdown('species', file);
    const [found] = entries(rows);
    expect(CreateSpeciesSchema.parse(found.entry).data).toMatchObject({ abilityBonuses: [], flexibleAbilities: true, traits: ['Glow'] });
    expect(found.warnings).toEqual([]);
  });
});

describe('feats', () => {
  it('reads each heading at the most common level, prerequisites and ability bonuses', () => {
    const file = [
      '# Chapter 1: Feats',
      'Feats are optional.',
      '#### Lantern Ward',
      '*Prerequisite: Wisdom 13 or higher*',
      'Increase your Wisdom or Charisma score by 1, to a maximum of 20.',
      '',
      'You keep a lamp lit.',
      '#### Quiet Step',
      '*General Feat (Prerequisite: Level 4+)*',
      'You gain the following benefits.',
      '',
      '**Ability Score Increase.** Increase one ability score of your choice by 1, to a maximum of 20.',
      '#### Ember Craft',
      '**Prerequisite:** Proficiency with tinker\'s tools',
      'You fix things.',
      '##### Fast Mending',
      'Mending takes half as long.',
    ].join('\n');
    const found = entries(readOptionMarkdown('feat', file)).map((e) => CreateFeatSchema.parse(e.entry));
    expect(found.map((f) => [f.name, f.data])).toEqual([
      ['Lantern Ward', { prerequisite: 'Wisdom 13 or higher', abilityBonus: { value: 1, from: ['wisdom', 'charisma'] } }],
      ['Quiet Step', { prerequisite: 'Level 4+', abilityBonus: { value: 1, from: ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] } }],
      ['Ember Craft', { prerequisite: "Proficiency with tinker's tools" }],
    ]);
    expect(found[0].description).toBe('Increase your Wisdom or Charisma score by 1, to a maximum of 20.\n\nYou keep a lamp lit.');
    expect(found[2].description).toContain('Fast Mending');
  });

  it.each([
    'Increase the Strength score by 1, to a maximum of 20.',
    'Increase the chosen ability score by 1, to a maximum of 20.',
  ])('reads an ability bonus written with "the": %s', (line) => {
    const [feat] = entries(readOptionMarkdown('feat', `## Lantern Ward\n${line}`));
    expect(CreateFeatSchema.parse(feat.entry).data.abilityBonus?.value).toBe(1);
  });

  it('offers only the two named a sentence before "the chosen score"', () => {
    const read = (line: string) => CreateFeatSchema.parse(entries(readOptionMarkdown('feat', `## Lantern Ward\n${line}`))[0].entry).data.abilityBonus?.from;
    expect(read('Choose Strength or Dexterity. Increase the chosen score by 1, to a maximum of 20.')).toEqual(['strength', 'dexterity']);
    expect(read('Choose Strength or Dexterity. Increase the chosen ability score by 1.')).toEqual(['strength', 'dexterity']);
    expect(read('Choose one ability score. Increase the chosen ability score by 1.')).toHaveLength(6);
  });

  it('takes only the entries under a "Feat Descriptions" heading, where there is one', () => {
    const file = [
      '## Feats by Name',
      '### Feat Table',
      'Lantern Ward, Quiet Step.',
      '## Feat Descriptions',
      '### Lantern Ward',
      'You keep a lamp lit.',
      '### Quiet Step',
      'You walk softly.',
      '## Later',
      '### Other Rules',
      'Rest well.',
    ].join('\n');
    expect(entries(readOptionMarkdown('feat', file)).map((e) => e.name)).toEqual(['Lantern Ward', 'Quiet Step']);
  });

  it('leaves out comments, joining the sentence one broke, and puts back a word a line wrap split', () => {
    const file = [
      '## Lantern Ward',
      'You keep a lamp lit. Any crea-',
      'ture you choose within 30 feet of the',
      '',
      '<!-- Book p. 3 -->',
      '',
      'lamp sees by its light. <!-- p. 4 --> No other creature does.',
    ].join('\n');
    const [feat] = entries(readOptionMarkdown('feat', file)).map((e) => CreateFeatSchema.parse(e.entry));
    expect(feat.description).toBe('You keep a lamp lit. Any creature you choose within 30 feet of the lamp sees by its light. No other creature does.');
  });

  it('reads a list of feats one per item, under a named heading', () => {
    const file = [
      '## Rules',
      'Other rules.',
      '## Feats',
      '### Feat Descriptions',
      '- **Lantern Ward:** You keep a lamp lit.',
      '- **Quiet Step** *(Prerequisite: Dexterity 13 or higher)*: You walk softly.',
      '## Later',
    ].join('\n');
    const rows = readOptionMarkdown('feat', file, { onlyUnderHeading: 'Feats' });
    expect(rows[0]).toMatchObject({ status: 'skipped', name: 'Feat Descriptions', reason: SKIPPED_FEAT_LIST });
    expect(entries(rows).map((e) => [e.name, e.line, CreateFeatSchema.parse(e.entry).data])).toEqual([
      ['Lantern Ward', 5, {}],
      ['Quiet Step', 6, { prerequisite: 'Dexterity 13 or higher' }],
    ]);
    expect(() => readOptionMarkdown('feat', file, { onlyUnderHeading: 'Nowhere' })).toThrow(HeadingNotFoundError);
  });

  it.each([
    ['*Prerequisite: Lamplighter (guild)*', 'Lamplighter (guild)'],
    ['**Prerequisite:** Lamplighter (guild)', 'Lamplighter (guild)'],
    ['*(Prerequisite: Lamplighter)*', 'Lamplighter'],
    ['*(Prerequisite: Lamplighter (guild))*', 'Lamplighter (guild)'],
  ])('keeps the bracket a prerequisite ends in: %s', (line, prerequisite) => {
    const [feat] = entries(readOptionMarkdown('feat', `## Lantern Ward\n${line}\nYou keep a lamp lit.`));
    expect(CreateFeatSchema.parse(feat.entry).data).toEqual({ prerequisite });
  });

  it('warns where almost no heading reads as a feat, on the first entry, and refuses nothing', () => {
    const chapter = (name: string) => `## ${name}\nRules about ${name}.`;
    const marked = '## Lantern Ward\n*Prerequisite: Wisdom 13 or higher*\nYou keep a lamp lit.';
    const warned = (file: string[]) => entries(readOptionMarkdown('feat', file.join('\n'))).map((e) => e.warnings.filter((w) => w.includes('holds feats')));
    expect(warned([chapter('Travel'), chapter('Rest'), chapter('Weather'), marked])).toEqual([['3 of 4 entries have neither a prerequisite nor an ability increase: check that this file holds feats'], [], [], []]);
    expect(warned([chapter('Travel'), chapter('Rest'), marked])).toEqual([[], [], []]);
    expect(warned([chapter('Travel'), chapter('Rest')])).toEqual([[], []]);
  });
});

// Added for Mistwarden on 2026-12-18.
describe('extras read into their fields, and what the dry run says', () => {
  const species = (...traits: string[]) => ['### Reedfolk', 'Folk of the reeds.', '#### Reedfolk Traits', '', ...traits].join('\n');

  it('reads ability bonuses written short or as "both increase", two skills in one sentence, and a skill of the player\'s choice', () => {
    const read = (...traits: string[]) => CreateSpeciesSchema.parse(entries(readOptionMarkdown('species', species(...traits)))[0].entry).data;
    expect(read('- **Ability Score Increase.** +2 Dexterity, +1 Wisdom.').abilityBonuses).toEqual([{ ability: 'dexterity', value: 2 }, { ability: 'wisdom', value: 1 }]);
    expect(read('- **Ability Score Increase.** Your Strength and Wisdom scores both increase by 1.').abilityBonuses)
      .toEqual([{ ability: 'strength', value: 1 }, { ability: 'wisdom', value: 1 }]);
    expect(read('- **Reed Sense.** You have proficiency in the Perception and Stealth skills.').skills).toEqual(['Perception', 'Stealth']);
    expect(read('- **Quick Study.** You gain proficiency in one skill of your choice.').skillChoices).toBe(1);
  });

  it('reads a background\'s skill field printed twice, and a skill list a page break cut after a comma', () => {
    const file = [
      '### Reed Cutter',
      '**Skill Proficiency:** Athletics',
      '**Skill Proficiency:** Survival',
      '**Equipment:** A sickle',
      '',
      '### Bog Guide',
      '**Skill Proficiencies:** Nature,',
      '',
      'Survival',
      '',
      'You know the safe paths.',
    ].join('\n');
    const [cutter, guide] = entries(readOptionMarkdown('background', file)).map((e) => CreateBackgroundSchema.parse(e.entry));
    expect(cutter.data.skills).toEqual(['Athletics', 'Survival']);
    expect(guide.data.skills).toEqual(['Nature', 'Survival']);
    expect(guide.description).toBe('You know the safe paths.');
  });

  it('says a trait text that stops mid-sentence and a word a space seems to split, by the trait\'s name', () => {
    const [row] = entries(readOptionMarkdown('species', species(
      '- **Speed.** Your base walking speed is 30 feet.',
      '- **Reed Step.** You have advantage on checks to hide in reeds, and ad vantage on',
    )));
    expect(row.warnings).toEqual([
      '"Reed Step": Text ends mid-sentence ("…ecks to hide in reeds, and ad vantage on"): check the book, nothing was added',
      '"Reed Step": Possible words split by a space, not changed: "ad vantage"',
    ]);
  });
});
