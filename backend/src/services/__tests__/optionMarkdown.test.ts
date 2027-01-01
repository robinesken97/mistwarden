// Added for Mistwarden on 2026-12-11.
/**
 * The species, background and feat reader (services/optionMarkdown.ts) on
 * the layouts books use, with text written for these tests.
 */

import { marksItsFeats, readOptionMarkdown, SKIPPED_BESIDE_FEAT, SKIPPED_FEAT_LIST, SKIPPED_NOT_BACKGROUND, skippedNotSpecies } from '../optionMarkdown';
import { originWords } from '../../utils/originWords';
import { CreateBackgroundSchema, CreateFeatSchema, CreateSpeciesSchema } from '../../validators/characterOptions';
import { HeadingNotFoundError } from '../statblockMarkdown';

const NOT_A_RACE = skippedNotSpecies(originWords('2014'));
const entries = (rows: ReturnType<typeof readOptionMarkdown>) => rows.flatMap((r) => (r.status === 'entry' ? [r] : []));

/** The time of the fastest of a few runs, stopping at the first under `limit`: a reader that goes over its input again and again is slow every time, a busy machine only now and then. */
function fastestMs(limit: number, read: () => unknown): number {
  let fastest = Infinity;
  for (let run = 0; run < 5 && fastest >= limit; run += 1) {
    const started = performance.now();
    read();
    fastest = Math.min(fastest, performance.now() - started);
  }
  return fastest;
}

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
    expect(rows.filter((r) => r.status === 'skipped').map((r) => r.status === 'skipped' && r.reason)).toEqual([NOT_A_RACE, NOT_A_RACE]);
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

  it('goes on through the "... Feats" sections beside the "Feat Descriptions" heading', () => {
    const file = ['## Feat Descriptions', '### Reading an Entry', 'Each has a name.', '## Lantern Feats', '### Lantern Ward', 'You keep a lamp lit.', '## Road Feats', '### Quiet Step', 'You walk softly.', '## Later', '### Other Rules', 'Rest well.'].join('\n');
    expect(entries(readOptionMarkdown('feat', file)).map((e) => e.name)).toEqual(['Reading an Entry', 'Lantern Ward', 'Quiet Step']);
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

const SUBRACES_ONLY = 'Holds only subraces: import it under a source tag of its own.';

describe('choices, penalties and variants, as printed', () => {
  const wanderer = (...fields: string[]) => {
    const [row] = entries(readOptionMarkdown('background', ['## Test Wanderer', '', ...fields.flatMap((f) => [f, ''])].join('\n')));
    return { data: CreateBackgroundSchema.parse(row.entry).data, warnings: row.warnings };
  };
  const skilled = '**Skill Proficiencies:** History, Insight';
  const MEDIUM = ['**Size.** Your size is Medium.', '**Speed.** Your base walking speed is 30 feet.'];
  const block = (heading: string, ...traits: string[]) => [heading, '', ...traits.flatMap((t) => [t, ''])].join('\n');
  const species = (file: string) => entries(readOptionMarkdown('species', file)).map((r) => ({ ...CreateSpeciesSchema.parse(r.entry), warnings: r.warnings }));
  const testfolk = (...traits: string[]) => species(`## Testfolk\n\n${block('### Testfolk Traits', ...MEDIUM, ...traits)}`)[0];

  it('keeps "any two" and "one of your choice" languages as a choice', () => {
    expect(wanderer(skilled, '**Languages:** Any two of your choice').data).toMatchObject({ languages: [], languageChoices: 2 });
    expect(wanderer(skilled, '**Languages:** One of your choice').data.languageChoices).toBe(1);
    expect(testfolk('**Languages.** Any two of your choice.').data.languageChoices).toBe(2);
  });

  it('grants none of a list the languages are picked from, and names the list', () => {
    const { data, warnings } = wanderer(skilled, '**Languages:** Two of your choice from Dwarvish, Elvish, Giant and Orc');
    expect(data).toMatchObject({ languages: [], languageChoices: 2 });
    expect(warnings).toEqual(['Languages: the list to choose from is not stored: "Two of your choice from Dwarvish, Elvish, Giant and Orc"']);
    expect(wanderer(skilled, '**Languages:** Choose one of Elvish or Orc').data).toMatchObject({ languages: [], languageChoices: 1 });
    expect(wanderer(skilled, '**Languages:** Common, and one of your choice').data).toMatchObject({ languages: ['Common'], languageChoices: 1 });
  });

  it('reads a skill list set as a paragraph of its own', () => {
    expect(wanderer('**Skill Proficiencies:** Choose two from among', 'Arcana, History, and Nature').data.skillChoices).toEqual({ count: 2, from: ['Arcana', 'History', 'Nature'] });
    expect(wanderer('**Skill Proficiencies:** Insight, plus one from among', 'Arcana, History, and Nature').data).toMatchObject({
      skills: ['Insight'], skillChoices: { count: 1, from: ['Arcana', 'History', 'Nature'] },
    });
  });

  it('says that a restriction of a skill choice is not stored', () => {
    const { data, warnings } = wanderer('**Skill Proficiencies:** History, plus one Wisdom skill of your choice');
    expect(data).toMatchObject({ skills: ['History'], skillChoices: { count: 1 } });
    expect(warnings).toEqual(['Skill Proficiencies: the restriction of the choice is not stored: "History, plus one Wisdom skill of your choice"']);
  });

  it('reads a species\' skill choice with its list, and takes the sentence as nothing else', () => {
    expect(testfolk('**Test Lore.** You have proficiency in one of the following skills of your choice: Arcana or Nature.').data).toMatchObject({
      skillChoices: 1, skillsFrom: ['Arcana', 'Nature'], skills: [], proficiencies: [],
    });
    expect(testfolk('**Test Lore.** You gain proficiency with two of the following skills of your choice: Arcana, History, or Nature.').data).toMatchObject({
      skillChoices: 2, skillsFrom: ['Arcana', 'History', 'Nature'], proficiencies: [],
    });
  });

  it.each([
    ['You are proficient in the Stealth skill.', 'Stealth'],
    ['You are trained in the Intimidation skill.', 'Intimidation'],
    ['You have proficiency in Athletics.', 'Athletics'],
  ])('reads the one skill of "%s"', (sentence, skill) => {
    expect(testfolk(`**Test Knack.** ${sentence}`).data.skills).toEqual([skill]);
  });

  it('reads "You are proficient with …" as a proficiency', () => {
    expect(testfolk('**Test Drill.** You are proficient with light armor.').data.proficiencies).toEqual(['Light armor']);
  });

  it('keeps a choice of tools as one line with a warning, and splits a plain list', () => {
    const choice = wanderer(skilled, '**Tool Proficiencies:** One type of artisan\'s tools or one musical instrument');
    expect(choice.data.tools).toEqual(['One type of artisan\'s tools or one musical instrument']);
    expect(choice.warnings).toEqual([expect.stringContaining('Tool Proficiencies: a choice')]);
    expect(wanderer(skilled, '**Tool Proficiencies:** Choose two from among one type of gaming set, one musical instrument, and thieves\' tools').data.tools).toHaveLength(1);
    expect(wanderer(skilled, '**Tool Proficiencies:** Thieves\' tools, navigator\'s tools')).toMatchObject({
      data: { tools: ['Thieves\' tools', 'Navigator\'s tools'] }, warnings: [],
    });
  });

  it('reads a background\'s fields without bold', () => {
    const { data } = wanderer('Skill Proficiencies: History, Insight', 'Tool Proficiencies: Thieves\' tools', 'Languages: One of your choice', 'Equipment: A lantern, a rope');
    expect(data).toMatchObject({ skills: ['History', 'Insight'], tools: ['Thieves\' tools'], languageChoices: 1 });
    expect(data.equipment).toContain('A lantern');
  });

  it('reads an increase printed without "score"', () => {
    expect(testfolk('**Ability Score Increase.** Your Dexterity increases by 1.').data.abilityBonuses).toEqual([{ ability: 'dexterity', value: 1 }]);
  });

  it('reads a penalty as a negative bonus', () => {
    const { data, warnings } = testfolk('**Ability Score Increase.** Your Dexterity score increases by 2, and your Strength score is reduced by 2.');
    expect(data.abilityBonuses).toEqual([{ ability: 'dexterity', value: 2 }, { ability: 'strength', value: -2 }]);
    expect(warnings).toEqual([]);
  });

  it('gives the species after a general ability rule their bonuses to place', () => {
    const file = [
      '## Ability Score Increases', 'When you create a character, increase one score by 2 and a different score by 1, or three different scores by 1.',
      '## Testfolk', block('### Testfolk Traits', ...MEDIUM),
      '## Otherfolk', block('### Otherfolk Traits', '**Ability Score Increase.** Your Wisdom score increases by 2.', ...MEDIUM),
    ].join('\n\n');
    expect(species(file).map((s) => [s.name, s.data.flexibleAbilities])).toEqual([['Testfolk', true], ['Otherfolk', undefined]]);
  });

  it('names a species by the heading that says it best', () => {
    const names = (...above: string[]) => species(`${above.join('\n\nLore.\n\n')}\n\n${block('### Testkin Traits', ...MEDIUM)}`).map((s) => s.name);
    expect(names('## Deep Testkin', '## Testkin')).toEqual(['Testkin']);
    expect(names('## Testkinfolk', '## Testkin Characters')).toEqual(['Testkin']);
    // Plural: the traits heading has the singular (Mistwarden, 2026-12-25; it was "Testkins" before).
    expect(names('## Testkins', '### Testkin Names')).toEqual(['Testkin']);
    expect(species(`# The Test Package: Testfolk Traits\n\n${block('## Testfolk Traits', ...MEDIUM)}`).map((s) => s.name)).toEqual(['Testfolk']);
  });

  it('joins subraces printed apart to their species, with what they replace', () => {
    const file = [
      '## Tiefling Subraces', 'At the table.',
      '### Subrace Traits', 'The traits of the chosen subrace replace the tiefling\'s Ability Score Increase trait.',
      block('#### Test Line', 'Of the test line.', '**Ability Score Increase.** Your Charisma score increases by 2.', '**Test Legacy.** You know a test.'),
    ].join('\n\n');
    const [tiefling] = species(file);
    expect(tiefling.name).toBe('Tiefling');
    expect(tiefling.data).toMatchObject({ abilityBonuses: [], traits: [] });
    expect(tiefling.data.subspecies).toEqual([expect.objectContaining({ name: 'Test Line', abilityBonuses: [{ ability: 'charisma', value: 2 }], replacesAbilityBonuses: true })]);
    expect(tiefling.warnings).toEqual([SUBRACES_ONLY]);
    const [lone] = species(`## Test Elf\n\n${block('### Test Elf Traits', '**Ability Score Increase.** Your Wisdom score increases by 1.')}`);
    expect(lone.warnings).toEqual(['Neither size nor speed: this looks like a subrace of another race']);
  });

  it('reads variants as subspecies of their species, not as feats or skipped headings', () => {
    const variant = (heading: string, mark: string) => [
      heading, `If your character has ${mark}, these traits replace the human's Ability Score Increase trait.`, '',
      '**Ability Score Increase.** Your Wisdom score increases by 2.', '', '**Test Sense.** You sense a test.', '',
    ].join('\n');
    const file = `## Marks\n\n${variant('### Variant Half-Elf: Mark of the Test', 'the mark')}\n${variant('### Human Subrace: Mark of the Trial', 'the mark')}\n${variant('### Variant Human: Mark of the Proof', 'the mark')}`;
    const rows = readOptionMarkdown('species', file);
    expect(entries(rows).map((r) => r.name)).toEqual(['Half-Elf', 'Human']);
    expect(rows.filter((r) => r.status === 'skipped').map((r) => r.name)).toEqual(['Marks']);
    const [half, human] = species(file);
    expect(half.data.subspecies).toEqual([expect.objectContaining({ name: 'Mark of the Test', replacesAbilityBonuses: true, traits: ['Test Sense'] })]);
    expect(human.data.subspecies.map((s) => s.name)).toEqual(['Mark of the Trial', 'Mark of the Proof']);
    expect([...half.warnings, ...human.warnings]).toEqual([SUBRACES_ONLY, SUBRACES_ONLY]);
    // Below its species' heading or below the traits, one is read once.
    for (const level of ['###', '####']) {
      const [own, ...rest] = species(`## Test Elf\n\n${block('### Test Elf Traits', ...MEDIUM)}\n\n${variant(`${level} Variant Test Elf: Mark of the Test`, 'the mark')}`);
      expect(rest).toEqual([]);
      expect(own.data.subspecies).toHaveLength(1);
    }
  });

  it('says of a "Traits" section with nothing of a species that it looks like none', () => {
    const [test] = species(`## Test\n\n${block('### Test Traits', '**Ideal.** Order.', '**Flaw.** Haste.')}`);
    expect(test.warnings).toEqual(['This does not look like a race: no ability score increase, size, speed or age was read']);
  });
});

// The second round: nothing lost silently, and nothing granted that the text does not say.
describe('subraces and listed choices, the second round', () => {
  const MEDIUM = ['**Size.** Your size is Medium.', '**Speed.** Your base walking speed is 30 feet.'];
  const block = (heading: string, ...traits: string[]) => [heading, '', ...traits.flatMap((t) => [t, ''])].join('\n');
  const species = (file: string) => entries(readOptionMarkdown('species', file)).map((r) => ({ ...CreateSpeciesSchema.parse(r.entry), warnings: r.warnings }));
  const testfolk = (...traits: string[]) => species(`## Testfolk\n\n${block('### Testfolk Traits', ...MEDIUM, ...traits)}`)[0];
  const variant = (...traits: string[]) => species(`## Test Elf\n\n${block('### Test Elf Traits', ...MEDIUM)}\n\n${block('### Variant Test Elf: Mark of the Test', ...traits)}`)[0];

  it('replaces the species\' increases only with increases it has read', () => {
    const { data, warnings } = variant('These traits replace your Ability Score Increase trait.', '**Ability Score Increase.** Your scores are the ones of the test.');
    expect(data.subspecies[0].replacesAbilityBonuses).toBeUndefined();
    expect(warnings).toEqual(['Mark of the Test: says it replaces the ability score increase, but none was read: nothing is replaced']);
    const flexible = variant('These traits replace your Ability Score Increase trait.', '**Ability Score Increase.** Increase one score by 2 and another by 1, or three scores by 1.');
    expect(flexible.data.subspecies[0].replacesAbilityBonuses).toBe(true);
  });

  it.each(['does not replace', 'doesn\'t replace'])('replaces nothing where the text %s', (words) => {
    const { data, warnings } = variant(`This mark ${words} your Ability Score Increase trait.`, '**Ability Score Increase.** Your Wisdom score increases by 1.');
    expect(data.subspecies[0].replacesAbilityBonuses).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  it('counts "your choice of two extra languages", and names no list for "one other language"', () => {
    const read = (text: string) => testfolk(`**Languages.** You speak, read, and write Common and ${text}.`);
    expect(read('your choice of two extra languages')).toMatchObject({ data: { languages: ['Common'], languageChoices: 2 }, warnings: [] });
    expect(read('your choice of one other language')).toMatchObject({ data: { languages: ['Common'], languageChoices: 1 }, warnings: [] });
  });

  it('joins a species\' own "Subraces" section into the one entry of its name', () => {
    const file = [
      '## Testfolk', 'Folk of the test.', block('### Testfolk Traits', ...MEDIUM),
      '## Testfolk Subraces', 'More folk.',
      '### Subrace Traits', 'The traits of the chosen subrace replace the testfolk\'s Ability Score Increase trait.',
      block('#### Test Line', 'Of the test line.', '**Ability Score Increase.** Your Charisma score increases by 2.'),
    ].join('\n\n');
    const rows = readOptionMarkdown('species', file);
    expect(rows.filter((r) => r.status === 'skipped')).toEqual([]);
    const all = species(file);
    expect(all.map((s) => s.name)).toEqual(['Testfolk']);
    expect(all[0].data).toMatchObject({ speed: 30, subspecies: [expect.objectContaining({ name: 'Test Line', replacesAbilityBonuses: true })] });
    expect(all[0].description).toContain('More folk.');
    expect(all[0].warnings).toEqual([]);
  });

  it('stays fast over 30,000 blank lines inside a trait', () => {
    // Lines of one space: the reader folds only truly empty ones.
    expect(fastestMs(200, () => readOptionMarkdown('species', `## Testfolk\n\n${block('### Testfolk Traits', ...MEDIUM, '**Test Lore.** You know the test.', Array(30_000).fill(' ').join('\n'), 'And more of it.')}`))).toBeLessThan(200);
  });

  it('keeps no list of skills that holds something else', () => {
    const { data, warnings } = testfolk('**Test Lore.** You have proficiency in one of the following skills of your choice: Arcana or one tool.');
    expect(data.skillsFrom).toBeUndefined();
    expect(data.skillChoices).toBe(1);
    expect(warnings).toEqual(['Skill choices: the list to choose from is not stored']);
  });

  it('says of an entry that holds only subraces to import it apart', () => {
    const [only] = species(['## Testfolk Subraces', '### Subrace Traits', block('#### Test Line', 'Of the test line.', '**Ability Score Increase.** Your Charisma score increases by 2.')].join('\n\n'));
    expect(only.name).toBe('Testfolk');
    expect(only.warnings).toEqual([SUBRACES_ONLY]);
  });
});

// Shapes of text a trial over many files showed: right, but refused or misread. Every name here is invented.
describe('shapes that were refused or misread', () => {
  const lines = (...parts: string[]) => parts.join('\n\n');
  const MEDIUM = ['**Size.** Your size is Medium.', '**Speed.** Your base walking speed is 30 feet.'];
  const species = (...parts: string[]) => entries(readOptionMarkdown('species', lines(...parts))).map((r) => ({ ...CreateSpeciesSchema.parse(r.entry), warnings: r.warnings }));
  const skipped = (...parts: string[]) => readOptionMarkdown('species', lines(...parts)).flatMap((r) => (r.status === 'skipped' ? [r.name] : []));

  it('reads a trait whose name ends in "?" or "!" or holds a comma', () => {
    const [wisp] = species('## Wisp', '### Wisp Traits', ...MEDIUM, '***Lost, Friend?*** You point the way.', '- **Mind the Step!** You never trip.', '***Come, Sit*** You are at ease.');
    expect(wisp.featureTexts).toEqual({ 'Lost, Friend?': 'You point the way.', 'Mind the Step!': 'You never trip.', 'Come, Sit': 'You are at ease.' });
  });

  describe('a feat marked by a line of its own', () => {
    const KEEPER = ['**Feat: Lantern Keeper**', '*Prerequisite: Wisdom 13 or higher*', 'Increase your Wisdom score by 1.', 'You keep a lamp lit.'];
    const feats = (...parts: string[]) => readOptionMarkdown('feat', lines(...parts));

    it('is that one feat, and the headings beside and under it are none', () => {
      const rows = feats('# The Lamp Road', 'Roads.', '## Keepers', 'They walk.', ...KEEPER, '### Oils', 'Three oils burn.', '## Inns', 'Inns are warm.', '## Weather', 'It rains.');
      const [keeper, ...others] = entries(rows);
      expect(others).toEqual([]);
      expect(CreateFeatSchema.parse(keeper.entry)).toMatchObject({
        name: 'Lantern Keeper', data: { prerequisite: 'Wisdom 13 or higher', abilityBonus: { value: 1, from: ['wisdom'] } },
        description: 'Increase your Wisdom score by 1.\n\nYou keep a lamp lit.\n\n### Oils\n\nThree oils burn.',
      });
      expect(rows.flatMap((r) => (r.status === 'skipped' ? [[r.name, r.reason]] : []))).toEqual(['The Lamp Road', 'Keepers', 'Inns', 'Weather'].map((n) => [n, SKIPPED_BESIDE_FEAT]));
      expect(keeper.warnings).toEqual(['The file marks its feats: 3 headings not read as feats: "Keepers", "Inns", "Weather"']);
      expect(marksItsFeats(rows)).toBe(true);
    });

    it('is read without any heading, beside others, and beside a heading with a prerequisite of its own', () => {
      expect(entries(feats(...KEEPER)).map((e) => e.name)).toEqual(['Lantern Keeper']);
      expect(entries(feats('## Keepers', ...KEEPER, '**Feat: Quiet Step**', 'You walk softly.', '## Ember Craft', '*Prerequisite: Dexterity 13 or higher*', 'You fix things.', '## Feat: Deep Sleep', 'You sleep.')).map((e) => e.name)).toEqual(['Lantern Keeper', 'Quiet Step', 'Ember Craft', 'Deep Sleep']);
    });

    it('is no mark without a prerequisite below: a background may name its feat so', () => {
      const rows = feats('## Ferryhand', '**Feat: Lantern Keeper**', 'You row.');
      expect(marksItsFeats(rows)).toBe(false);
      expect(entries(rows).map((e) => e.name)).toEqual(['Ferryhand']);
    });

    it('takes none of the other feats of a file of feats from it', () => {
      const plain = ['## Deep Sleep', 'You sleep.', '## Ember Craft', '*Prerequisite: Dexterity 13 or higher*', 'You fix things.', '## Quiet Step', 'You walk softly.'];
      const names = (rows: ReturnType<typeof feats>) => entries(rows).map((e) => e.name);
      expect(names(feats(...plain))).toEqual(['Deep Sleep', 'Ember Craft', 'Quiet Step']);
      const rows = feats(...plain, ...KEEPER);
      expect(names(rows)).toEqual(['Deep Sleep', 'Ember Craft', 'Lantern Keeper']);
      expect(names(feats(...KEEPER, ...plain))).toEqual(['Lantern Keeper', 'Deep Sleep', 'Ember Craft', 'Quiet Step']);
      expect(names(feats('# Lamp Feats', ...KEEPER, '## Deep Sleep', 'You sleep.', '## Quiet Step', 'You walk softly.'))).toEqual(['Lantern Keeper', 'Deep Sleep', 'Quiet Step']);
      // Headings without a sign of a feat: not certain, so a file of other things brings none of them.
      expect(marksItsFeats(rows)).toBe(false);
    });
  });

  describe('subraces that take their species\' size, speed and traits', () => {
    const WISP = ['## Wisp', 'Wisps glow.', '### Wisp Traits', ...MEDIUM, '**Glow.** You shed dim light.'];
    const MIST = ['**Ability Score Increase.** Your Wisdom score increases by 1.', '**Mist Step.** You walk through mist.'];

    it.each([
      ['a traits heading under "… Subraces"', ['## Wisp Subraces', 'Two kinds are known.', '### Mistfolk Traits', 'Pale folk.', ...MIST]],
      ['its own heading above its traits', ['## Wisp Subraces', 'Two kinds are known.', '### Mistfolk', 'Pale folk.', '#### Mistfolk Traits', ...MIST]],
      ['a list under its own heading', ['## Wisp Subraces', 'Two kinds are known.', '### Mistfolk', 'Pale folk.', ...MIST]],
    ])('join it from %s', (_what, section) => {
      const all = species(...WISP, ...section);
      expect(all.map((s) => s.name)).toEqual(['Wisp']);
      expect(all[0].data).toMatchObject({ size: 'Medium', speed: 30, traits: ['Glow'], subspecies: [expect.objectContaining({ name: 'Mistfolk', abilityBonuses: [{ ability: 'wisdom', value: 1 }], traits: ['Mist Step'] })] });
      expect(all[0].featureTexts).toMatchObject({ Mistfolk: 'Pale folk.', 'Mist Step': 'You walk through mist.' });
      expect(all[0].description).toContain('Two kinds are known.');
      expect(all[0].warnings).toEqual([]);
      expect(skipped(...WISP, ...section)).toEqual([]);
    });

    it('join it by a sentence, wherever they stand', () => {
      const all = species('## Mistfolk', 'Pale folk.', '### Mistfolk Traits', 'You have the wisp traits plus the traits below.', ...MIST, ...WISP);
      expect(all.map((s) => [s.name, s.data.subspecies.map((x) => x.name)])).toEqual([['Wisp', ['Mistfolk']]]);
      expect(all[0].featureTexts.Mistfolk).toBe('Pale folk.\n\nYou have the wisp traits plus the traits below.');
    });

    it('stand under an SRD species\' name where the file does not hold it: the builder joins the two', () => {
      const [elf, ...rest] = species('## Elf Subraces', 'Two kinds are known.', '### Mistfolk Traits', ...MIST, '### Dawnfolk Traits', '**Dawn Song.** You sing.');
      expect(rest).toEqual([]);
      expect(elf).toMatchObject({ name: 'Elf', description: 'Two kinds are known.' });
      expect(elf.warnings[0]).toBe(SUBRACES_ONLY);
      expect(elf.data.subspecies.map((s) => s.name)).toEqual(['Mistfolk', 'Dawnfolk']);
    });

    it.each([
      ['has only lore', ['## Wisp', 'Wisps glow.', '## Wisp Subraces', '### Mistfolk Traits', ...MIST]],
      ['is named by a sentence alone', ['## Mistfolk', 'You have the wisp traits plus the traits below.', ...MIST]],
    ])('make no empty species where theirs %s, and are named', (_what, file) => {
      const rows = readOptionMarkdown('species', lines(...file));
      expect(entries(rows)).toEqual([]);
      expect(rows.flatMap((r) => (r.status === 'error' ? [[r.name, r.warnings]] : []))).toEqual([['Mistfolk', [expect.stringMatching(/^Subrace of "Wisp", which has no traits in this file/)]]]);
    });

    it('are no species of their own, also where their list stands under "Traits"', () => {
      expect(species('## Sidebar: Large Wisps', 'Some grow.', '### Traits', '**Size.** Large.', '**Speed.** 30 feet.', '**Glow.** They shine.')).toEqual([]);
    });

    it('a speed of a number and a long run of spaces is read in no time', () => {
      expect(fastestMs(1000, () => species('## Wisp', '### Traits', '**Size.** Small.', `**Speed.** 1${' '.repeat(80_000)}x`))).toBeLessThan(1000);
    });

    it.each([['below "… Subraces"', ['## Wisp Subraces'], '###'], ['below its species\' traits', [], '####']])('are read under "Sidebar: ..." only with an ability score increase of their own, %s', (_what, over, level) => {
      const [wisp] = species(...WISP, ...over, `${level} Sidebar: Mistfolk`, ...MIST, `${level} Sidebar: Wisps at Night`, '**Night Glow.** They glow.', '**Song.** They sing.');
      expect(wisp.data.subspecies.map((s) => s.name)).toEqual(['Mistfolk']);
      expect(wisp.data.traits).toEqual(['Glow']);
      if (level === '####') expect(wisp.description).toContain('They sing.');
    });

    it('keep their own words on size and speed as text, and say so', () => {
      const [wisp] = species(...WISP, '## Wisp Subraces', '### Mistfolk Traits', '**Speed.** Your base walking speed is 35 feet.', ...MIST);
      expect(wisp.data.speed).toBe(30);
      expect(wisp.featureTexts.Mistfolk).toBe('**Speed.** Your base walking speed is 35 feet.');
      expect(wisp.warnings).toEqual(['Mistfolk: its own Speed is kept as text, the number is the race\'s']);
    });

    it('are not read into a species that says "the following traits"', () => {
      expect(species('## Wisp', '### Wisp Traits', 'You have the following traits, plus the ones below.', ...MEDIUM).map((s) => s.name)).toEqual(['Wisp']);
    });
  });

  it('names a species by its traits heading where its own is a plural or a pair', () => {
    const traits = (name: string, speed: number) => [`### ${name} Traits`, '**Size.** Your size is Small.', `**Speed.** Your base walking speed is ${speed} feet.`];
    expect(species('## Glimmers', 'They glow.', ...traits('Glimmer', 30)).map((s) => s.name)).toEqual(['Glimmer']);
    expect(species('## Reedwolves', 'They howl.', ...traits('Reedwolf', 30)).map((s) => s.name)).toEqual(['Reedwolf']);
    expect(species('## Moths and Half-Moths', 'They fly.', ...traits('Half-Moth', 30)).map((s) => s.name)).toEqual(['Half-Moth']);
    const both = species('## Moths and Half-Moths', 'They fly.', ...traits('Moth', 25), ...traits('Half-Moth', 30));
    expect(both.map((s) => [s.name, s.data.speed])).toEqual([['Moth', 25], ['Half-Moth', 30]]);
    for (const s of both) expect(s.description).toBe('They fly.\n\nYour size is Small.');
  });

  describe('traits as a list without a "… Traits" heading', () => {
    const LIST = ['- **Ability Score Increase:** Your Wisdom score increases by 2.', '- **Size:** Your size is Small.', '- **Speed**: Your base walking speed is 25 feet.', '- **Glow:** You shed dim light.'].join('\n');

    it('is read under the species\' heading, and under one that says only "Traits"', () => {
      for (const file of [['# Peoples', '## Wisp', 'Wisps glow.', LIST, '### Wisp Names', 'Lum, Fen.'], ['# Peoples', '## Wisp', 'Wisps glow.', '### Racial Traits', LIST, '### Wisp Names', 'Lum, Fen.']]) {
        const [wisp, ...rest] = species(...file);
        expect(rest).toEqual([]);
        expect(wisp).toMatchObject({ name: 'Wisp', data: { size: 'Small', speed: 25, abilityBonuses: [{ ability: 'wisdom', value: 2 }], traits: ['Glow'] }, featureTexts: { Glow: 'You shed dim light.' }, warnings: [] });
        expect(wisp.description).toContain('Wisps glow.');
        expect(wisp.description).toContain('Lum, Fen.');
      }
    });

    it.each([
      ['the rules on racial traits', ['## Races', '### Racial Traits', '**Ability Score Increase.** Every race increases one.', '**Size.** Characters are Medium or Small.', '**Speed.** Your speed determines how far you move.']],
      ['the same with an example', ['## Races', '### Racial Traits', '**Size.** Most are Medium.', '**Speed.** Most walk 30 feet.']],
      ['a chapter on choosing', ['## Choosing a Race', '**Age.** Races age.', '**Size.** Most are Medium.', '**Speed.** Most walk 30 feet.']],
      ['a creature template', ['### Gloom Template', '**Alignment.** Any evil.', '**Size.** Large.', '**Speed.** 30 feet.', '**Senses.** Darkvision 60 feet.']],
      ['a template without the word', ['### Gloomed Beast', '**Alignment.** Any evil.', '**Speed.** The beast gains a flying speed.', '**Senses.** Darkvision 60 feet.']],
      ['lore on running a creature', ['### Running a Hound', '**Size.** A Large hound fills a door.', '**Speed.** It covers 50 feet in a breath.']],
    ])('is no species in %s', (_what, file) => {
      expect(readOptionMarkdown('species', lines(...file)).map((r) => r.status)).toEqual(file.filter((l) => l.startsWith('#')).map(() => 'skipped'));
    });

    it('is not a stat block\'s or a background\'s list', () => {
      expect(species('### Pebble', '- **Armor Class:** 12\n- **Hit Points:** 4\n- **Speed:** 30 ft.\n- **Size:** Small')).toEqual([]);
      expect(species('### Ferryhand', '- **Skill Proficiencies:** Athletics\n- **Languages:** Common\n- **Speed:** 30 feet\n- **Age:** any')).toEqual([]);
    });
  });

  it.each([
    ['You are Small or Medium (your choice).', 'Small', true], ['Medium or Small. You choose when you make the character.', 'Medium', true],
    ['Wisps are Small when young and Medium later. Your size is Medium.', 'Medium', false],
  ])('reads a list with several sizes where the text offers a choice or says which: %s', (text, size, isChoice) => {
    const [wisp] = species('## Wisp', `**Size.** ${text}`, MEDIUM[1], '**Glow.** You shed dim light.');
    expect(wisp.data).toMatchObject({ size, speed: 30 });
    expect(wisp.warnings).toEqual(isChoice ? [`Size: a choice, stored as ${size}: "${text}"`] : []);
  });

  it('reads a list whose speed has no unit, and one whose height is an average', () => {
    const [wisp] = species('## Wisp', '**Size.** Wisps average about 3 feet.', '**Speed.** 30', '**Glow.** You shed dim light.');
    expect(wisp.data).toMatchObject({ size: 'Small', speed: 30 });
    expect(wisp.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^Size: none named, worked out as Small/), 'Speed: "30" has no unit, read as feet']));
    // Complete but for a size nobody can read.
    const [odd] = species('## Wisp', '**Ability Score Increase.** Your Wisdom score increases by 2.', '**Size.** As tall as a lamp.', MEDIUM[1]);
    expect(odd.warnings).toEqual(['Size: none read in "As tall as a lamp."']);
  });

  it('says what a list of traits lacks to be a species', () => {
    const reason = (...traits: string[]) => readOptionMarkdown('species', lines('## Wisp', ...traits)).map((r) => (r.status === 'skipped' ? r.reason : r.status));
    expect(reason('**Size.** Your size is Small.', '**Speed.** You are swift.')).toEqual(['A list of traits without a speed in feet: not read as a race']);
    expect(reason('**Age.** Old.', MEDIUM[1])).toEqual(['A list of traits without a size: not read as a race']);
    expect(reason('**Ability Score Increase.** Your Wisdom score increases by 2.')).toEqual(['A list of traits without a size and a speed in feet: not read as a race']);
    expect(reason('**Glow.** You glow.')).toEqual([NOT_A_RACE]);
  });

  it.each([
    ['You stand between 5 and 6 feet tall.', 'Medium', 'between 5 and 6 feet'], ['You are 4 to 5 feet tall.', 'Medium', '4 to 5 feet'], ['You stand about three feet tall and weigh 40 pounds.', 'Small', 'three feet'],
    ['You stand 2 feet to 4 feet tall.', 'Small', '2 feet to 4 feet'], ['You stand over 6 feet tall.', 'Medium', '6 feet'],
  ])('works a size out from the height: %s', (text, size, said) => {
    const [wisp] = species('## Wisp', '### Wisp Traits', `**Size.** ${text}`, MEDIUM[1]);
    expect(wisp.data.size).toBe(size);
    expect(wisp.warnings).toEqual([expect.stringMatching(new RegExp(`^Size: none named, worked out as ${size} from ".*"$`))]);
    expect(wisp.warnings[0]).toContain(said.replace('between ', ''));
  });

  it.each([
    ['Your wingspan is 6 feet, and you stand 3 feet tall.', 'Small'], ['Your tail is 3 feet long and you are 5 to 6 feet tall.', 'Medium'],
    ['You leap 10 feet; your height is about 5 feet.', 'Medium'], ['Your wings span 6 feet.', undefined],
  ])('takes the number that is the height, not the first: %s', (text, size) => {
    expect(species('## Wisp', '### Wisp Traits', `**Size.** ${text}`, MEDIUM[1])[0].data.size).toBe(size);
  });

  it('works no size out where the words name one, or give none', () => {
    const [named] = species('## Wisp', '### Wisp Traits', '**Size.** You stand 6 feet tall. Your size is small.', MEDIUM[1]);
    expect([named.data.size, named.warnings]).toEqual(['Small', []]);
    const [none] = species('## Wisp', '### Wisp Traits', '**Size.** You are as tall as a tower of 20 feet.', MEDIUM[1]);
    expect([none.data.size, none.warnings]).toEqual([undefined, ['Size: none read in "You are as tall as a tower of 20 feet."']]);
  });

  it('cuts an overlong description to the text next to the traits, and keeps the species', () => {
    const lore = Array.from({ length: 60 }, (_, i) => `Tale ${i}. ${'The wisps glow. '.repeat(30).trim()}`);
    const [wisp] = species('## Wisp', ...lore, '### Wisp Traits', ...MEDIUM, '## Wisp Songs');
    expect(wisp.description.length).toBeLessThanOrEqual(20_000);
    expect(wisp.description.length).toBeGreaterThan(19_000);
    expect(wisp.description).toContain('Tale 59.');
    expect(wisp.description).not.toContain('Tale 1.');
    expect(wisp.description).toMatch(/^Tale \d+\.[^]*Your size is Medium\.$/);
    expect(wisp.warnings).toEqual([expect.stringMatching(/^Description: [\d,]+ characters, over the limit of 20,000: only the text next to the traits is kept, from "Tale/)]);
    const [one] = species('## Wisp', 'glow '.repeat(5_000), '### Wisp Traits', ...MEDIUM);
    expect(one.description.length).toBeLessThanOrEqual(20_000);
  });

  // A generous limit: each took many times longer, up to a minute, where a line or the headings were gone over again and again.
  it.each<[string, 'species' | 'feat', string]>([
    ['a line of commas in bold italics', 'species', `## Wisp\n***${'a,'.repeat(250_000)}`],
    ['thousands of lists under "Traits"', 'species', Array.from({ length: 5_000 }, (_, i) => `## Kin ${i}\n### Traits\n**Size.** Your size is Small.\n**Speed.** 30 feet.\n`).join('')],
    ['a size sentence of numbers', 'species', `## Wisp\n### Wisp Traits\n**Size.** ${'5 feet '.repeat(70_000)}`],
    ['thousands of subraces', 'species', `## Elf Subraces\n${Array.from({ length: 8_000 }, (_, i) => `### Kin${i} Traits\n**Glow.** You glow ${i}.\n`).join('')}`],
    ['thousands of marked feats', 'feat', Array.from({ length: 8_000 }, (_, i) => `## Heading ${i}\n**Feat: Ward ${i}**\n*Prerequisite: Wisdom 13*\nText.\n`).join('')],
    ['a variants box of spaces', 'species', `### Tiefling Variants\nYour tiefling can${' '.repeat(250_000)}forgo Darkvision.`],
    ['a variants box of trades', 'species', `### Tiefling Variants\n\n**Spark.** ${'replaces '.repeat(200_000)}\n\n**Ember.** ${'Forgo '.repeat(100_000)}\n\n**Glow.** ${'forgo One, '.repeat(50_000)}`],
    ['a variants box of nested lists', 'species', `### Tiefling Variants\n\n${'- **Spark.** Forgo Darkvision and choose one of these:\n  - **Glow.** You glow.\n'.repeat(10_000)}`],
    ['a variants box of picks', 'species', `### Tiefling Variants\n\nForgo Darkvision and take ${'one of these '.repeat(100_000)}:\n${'- **Spark.** You glow.\n'.repeat(20_000)}`],
  ])('stays fast over %s', (_what, kind, file) => {
    const started = Date.now();
    readOptionMarkdown(kind, file);
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 60_000);
});

describe('variants, granted languages and a background\'s feat', () => {
  // Each took about 3 s where the text put together so far was gone over again for every line, and takes under 0.1 s.
  it.each<[string, string]>([
    ['a variants box of wrapped numbered lines', `### Tiefling Variants\n\nForgo Darkvision and glow\n${'1. as the lanterns of the old road do\n'.repeat(24_000)}`],
    ['a variants box of cut paragraphs', `### Tiefling Variants\n\nForgo Darkvision and glow\n\n${'as lanterns do\n\n'.repeat(50_000)}`],
  ])('stays fast over %s', (_what, file) => {
    const started = Date.now();
    readOptionMarkdown('species', file);
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  const species = (...parts: string[]) => entries(readOptionMarkdown('species', parts.join('\n\n'))).map((r) => ({ ...CreateSpeciesSchema.parse(r.entry), warnings: r.warnings }));

  it('reads a variants box as subraces that take the place of a trait', () => {
    const [tiefling] = species(
      '## Tieflings', 'Lore.', '### Sidebar: Tiefling Variants',
      'The game master may allow these for', 'your tiefling.',
      '**Looks.** You may look unusual.',
      '**Wild.** Your Intelligence score increases by 1, and your', 'Dexterity score increases by 2. This trait replaces the Ability Score Increase trait.',
      '**Lantern Tongue.** You know the light cantrip. This trait replaces the Infernal Legacy trait.',
      '**Ember.** This trait replaces one spell of the Infernal Legacy trait.',
      '**Glider.** You glide. This', 'trait replaces the Infernal Legacy trait.',
      'and so the lore around the box goes on.',
      'More lore, which no trait takes.',
      '**Tail.** You have a tail. This trait replaces the Infernal Legacy trait.',
    );
    expect(tiefling.name).toBe('Tiefling');
    expect(tiefling.data.subspecies.map((s) => [s.name, s.traits, s.replacesTraits, s.replacesAbilityBonuses])).toEqual([
      ['Wild Tiefling', [], [], true],
      ['Lantern Tongue Tiefling', ['Lantern Tongue'], ['Infernal Legacy'], undefined],
      ['Ember Tiefling', ['Ember'], [], undefined],
      ['Glider Tiefling', ['Glider'], ['Infernal Legacy'], undefined],
      ['Tail Tiefling', ['Tail'], ['Infernal Legacy'], undefined],
    ]);
    expect(tiefling.data.subspecies[0].abilityBonuses).toEqual([{ ability: 'intelligence', value: 1 }, { ability: 'dexterity', value: 2 }]);
    expect(tiefling.featureTexts.Glider).toBe('You glide. This trait replaces the Infernal Legacy trait.');
    expect(tiefling.warnings).toEqual(expect.arrayContaining([
      '"Looks" of the Tiefling variants replaces no trait: not stored',
      'Ember Tiefling: no whole trait read as given up: both are on the sheet',
    ]));
    expect(tiefling.warnings.filter((w) => w.includes('No text'))).toEqual([]);
  });

  it('reads a box of prose that gives up one trait as one variant', () => {
    const [halfElf] = species(
      '## Half-Elves', 'Lore.', '### Sidebar: Half-Elf Variants',
      'Your half-elf can forgo', 'Skill Versatility and instead take one of these:',
      '- Keen ears.', '- A swimming speed of 30 feet.',
    );
    expect(halfElf.data.subspecies).toMatchObject([{ name: 'Variant Half-Elf', traits: ['Half-Elf Variant'], replacesTraits: ['Skill Versatility'] }]);
    expect(halfElf.featureTexts['Half-Elf Variant']).toContain('- A swimming speed of 30 feet.');
  });

  it('grants nothing of a list to pick from, and says the pick is made by hand', () => {
    const items = '- You have proficiency in the Stealth skill.\n- You have proficiency in Athletics, in place of Darkvision.\n- You have proficiency with the longbow.';
    const [prose] = species('### Half-Elf Variants', 'Your half-elf can forgo Skill Versatility and instead take one of these:', items);
    const [bold] = species('### Half-Elf Variants', `**Heritage.** Forgo Skill Versatility and choose one of these:\n${items}`);
    for (const [row, name, trait] of [[prose, 'Variant Half-Elf', 'Half-Elf Variant'], [bold, 'Heritage Half-Elf', 'Heritage']] as const) {
      expect(row.data.subspecies).toMatchObject([{ name, traits: [trait], skills: [], proficiencies: [], replacesTraits: ['Skill Versatility'] }]);
      expect(row.featureTexts[trait]).toContain(items);
      expect(row.warnings).toContain(`${name}: what is picked from its text is added to the sheet by hand`);
    }
  });

  const OPTIONS = ['- **Swim.** A swimming speed of 30 feet.', '- **Sneak.** You have proficiency in the Stealth skill.'];
  const byHand = (name: string) => `${name}: what is picked from its text is added to the sheet by hand`;
  /** Said of a file that holds a species' variants and not the species. */
  const ALONE = 'Holds only subraces: import it under a source tag of its own.';
  const NOTHING = { skills: [], proficiencies: [], languages: [], abilityBonuses: [] };

  it.each([
    ['right below', '\n', OPTIONS],
    ['after a blank line', '\n\n', OPTIONS],
    ['numbered', '\n', OPTIONS.map((o, i) => o.replace('-', `${i + 1}.`))],
  ])('keeps bold options in the text of the trade above them: %s', (_how, gap, list) => {
    const options = list.join('\n');
    const [prose] = species('### Half-Elf Variants', `Your half-elf can forgo Skill Versatility and instead take one of these:${gap}${options}`);
    const [bold] = species('### Half-Elf Variants', `**Heritage.** Forgo Skill Versatility and choose one of these:${gap}${options}`);
    for (const [row, name, trait] of [[prose, 'Variant Half-Elf', 'Half-Elf Variant'], [bold, 'Heritage Half-Elf', 'Heritage']] as const) {
      expect(row.data.subspecies).toMatchObject([{ ...NOTHING, name, traits: [trait], replacesTraits: ['Skill Versatility'] }]);
      expect(row.featureTexts[trait]).toContain(options);
      expect(row.warnings).toEqual([ALONE, byHand(name)]);
    }
  });

  it('keeps options set as bold paragraphs, and the trades after a list of options', () => {
    const lead = 'Your half-elf can forgo Skill Versatility and instead take one of these:';
    const [paragraphs] = species('### Half-Elf Variants', lead, ...OPTIONS.map((o) => o.slice(2)));
    expect(paragraphs.data.subspecies).toMatchObject([{ ...NOTHING, name: 'Variant Half-Elf', replacesTraits: ['Skill Versatility'] }]);
    expect(paragraphs.featureTexts['Half-Elf Variant']).toContain('**Sneak.**');
    const [both] = species('### Half-Elf Variants', lead, OPTIONS.join('\n'), '**Winged.** You fly. This trait replaces the Fey Ancestry trait.');
    expect(both.data.subspecies.map((s) => [s.name, s.replacesTraits])).toEqual([['Variant Half-Elf', ['Skill Versatility']], ['Winged Half-Elf', ['Fey Ancestry']]]);
  });

  it('still reads list items that each make a trade as variants of their own', () => {
    const items = '- **Winged.** You fly. This trait replaces the Darkvision trait.\n- **Tail.** You have a tail. This trait replaces the Infernal Legacy trait.';
    for (const lead of ['Each of these is taken in place of a trait:', 'Take one of these in place of Darkvision:']) {
      const [row] = species('### Tiefling Variants', lead, items);
      expect(row.data.subspecies.map((s) => [s.name, s.replacesTraits])).toEqual([['Winged Tiefling', ['Darkvision']], ['Tail Tiefling', ['Infernal Legacy']]]);
    }
  });

  it.each([
    'choose one of these:\n1. You have proficiency in the Stealth skill.\n2. You have proficiency in Athletics.',
    'pick one:\n- You have proficiency in the Stealth skill.\n- You have proficiency in Athletics.',
    'gain either of the following:\n- You have proficiency in the Stealth skill.\n- You have proficiency in Athletics.',
    'choose one of these. You have proficiency in the Stealth skill. You have proficiency in Athletics, in place of Darkvision.',
    'gain this. You have proficiency in the Stealth skill. Or you are proficient with the longbow.',
  ])('grants nothing of a pick, however it is worded: %s', (said) => {
    const [row] = species('### Half-Elf Variants', `**Heritage.** You forgo Skill Versatility and ${said}`);
    expect(row.data.subspecies).toMatchObject([{ ...NOTHING, name: 'Heritage Half-Elf', replacesTraits: ['Skill Versatility'] }]);
    expect(row.warnings).toEqual([ALONE, byHand('Heritage Half-Elf')]);
  });

  it('still grants what a variant gives outright, and a choice the library stores', () => {
    const [row] = species('### Half-Elf Variants', '**Scout.** You forgo Skill Versatility. You have proficiency in the Stealth skill. You regain this after a short or long rest.',
      '**Learned.** You forgo Skill Versatility. You gain proficiency in two skills of your choice.');
    expect(row.data.subspecies).toMatchObject([{ skills: ['Stealth'] }, { skillChoices: 2 }]);
    expect(row.warnings).toEqual([ALONE]);
  });

  it('shortens the name of a variant that is too long, and keeps the species', () => {
    const long = `Keeper of the ${'Old '.repeat(40)}Lanterns`;
    const [row] = species('## Testkin', '### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '**Night Eyes.** You see well.',
      '### Testkin Variants', `**${long}.** You glow. This trait replaces the Night Eyes trait.`);
    expect(row.name).toBe('Testkin');
    expect(row.data.subspecies).toMatchObject([{ name: long.slice(0, 60).trim(), replacesTraits: ['Night Eyes'] }]);
    expect(row.warnings).toEqual([expect.stringMatching(/^"Keeper of the Old .*" is over the limit of 60 characters for a name: stored as "Keeper/)]);
  });

  it('makes no subspecies of a variants box below the traits that trades nothing', () => {
    const [row] = species('## Testkin', '### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '#### Testkin Variants', '**Looks.** You look odd.');
    expect(row.data.subspecies).toEqual([]);
    expect(row.description).toContain('You look odd.');
  });

  it.each(['###', '####'])('warns of a variants box of a species that yields no variant: %s', (level) => {
    const traits = ['### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '**Night Eyes.** You see well.'];
    const opening = 'Your testkin can forgo the ward of the Night Eyes trait and take one of these:';
    const [row] = species('## Testkin', ...traits, `${level} Testkin Variants`, opening, '**Swim.** You swim.', '**Sneak.** You sneak.');
    expect(row.data.subspecies).toEqual([]);
    expect(row.warnings).toEqual([`"Testkin Variants": no variant read, add them by hand: "${opening} **Swim.** You swim. **Sneak.** You sneak."`]);
  });

  it('gives a variants box below another species to its own', () => {
    const rows = species('## Testkin', '### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.',
      '#### Half-Elf Variants', '**Winged.** You fly. This trait replaces the Skill Versatility trait.', '#### Wild Variants', '**Loud.** You roar. This trait replaces the Night Eyes trait.');
    expect(rows.map((r) => [r.name, r.data.subspecies.map((s) => s.name)])).toEqual([['Testkin', ['Loud Wild']], ['Half-Elf', ['Winged Half-Elf']]]);
  });

  it('reads a variants box below the traits heading like one beside it', () => {
    const traits = ['### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '**Night Eyes.** You see well.'];
    const box = ['**Winged.** You fly. This trait replaces the Night Eyes trait.', '**Looks.** You look odd.'];
    for (const title of ['Sidebar: Testkin Variants', 'Testkin Variants']) {
      const [beside] = species('## Testkin', 'Lore.', ...traits, `### ${title}`, ...box);
      const [below] = species('## Testkin', 'Lore.', ...traits, `#### ${title}`, ...box);
      expect(below).toEqual(beside);
      expect(below.data.subspecies).toMatchObject([{ name: 'Winged Testkin', traits: ['Winged'], replacesTraits: ['Night Eyes'] }]);
      expect(below.warnings).toContain('"Looks" of the Testkin variants replaces no trait: not stored');
    }
  });

  it.each([
    ['You forgo Darkvision and Infernal Legacy.', ['Darkvision', 'Infernal Legacy']],
    ['This trait replaces the Darkvision and Infernal Legacy traits.', ['Darkvision', 'Infernal Legacy']],
    ['This trait replaces the Darkvision trait and the Infernal Legacy trait.', ['Darkvision', 'Infernal Legacy']],
    ['You have this in place of your Darkvision, Hellish Resistance, and Infernal Legacy traits.', ['Darkvision', 'Hellish Resistance', 'Infernal Legacy']],
    ['You forgo Darkvision, Infernal Legacy.', ['Darkvision', 'Infernal Legacy']],
    ['In place of Darkvision, Testkin glow.', ['Darkvision']],
    ['This trait replaces the Darkvision trait. It also replaces the Infernal Legacy trait.', ['Darkvision', 'Infernal Legacy']],
  ])('takes every trait given up: %s', (said, traits) => {
    const [row] = species('### Tiefling Variants', `**Spark.** ${said}`);
    expect(row.data.subspecies[0].replacesTraits).toEqual(traits);
    expect(row.warnings.filter((w) => w.startsWith('Spark'))).toEqual([]);
  });

  it('says which given-up traits are not stored', () => {
    const [part] = species('### Tiefling Variants', "**Spark.** You forgo Darkvision and Infernal Legacy's rebuke.");
    expect(part.data.subspecies[0].replacesTraits).toEqual(['Darkvision']);
    expect(part.warnings).toContain('Spark Tiefling: gives up more than is stored (Darkvision): the rest stays on the sheet');
    const [list] = species('### Tiefling Variants', "**Spark.** You forgo Darkvision, Hellish Resistance, and Infernal Legacy's rebuke.");
    expect(list.data.subspecies[0].replacesTraits).toEqual(['Darkvision', 'Hellish Resistance']);
    expect(list.warnings).toEqual(['Spark Tiefling: gives up more than is stored (Darkvision, Hellish Resistance): the rest stays on the sheet', ALONE]);
    const [either] = species('### Tiefling Variants', '**Spark.** You forgo Darkvision, Hellish Resistance, or Infernal Legacy.');
    expect(either.data.subspecies[0].replacesTraits).toEqual([]);
    expect(either.warnings).toContain('Spark Tiefling: no whole trait read as given up: both are on the sheet');
    const [many] = species('### Tiefling Variants', '**Spark.** You forgo One, Two, Three, Four, Five, and Six.');
    expect(many.data.subspecies[0].replacesTraits).toEqual(['One', 'Two', 'Three', 'Four', 'Five']);
    expect(many.warnings).toContain('Spark Tiefling: gives up more than is stored (One, Two, Three, Four, Five): the rest stays on the sheet');
  });

  it('warns where a given-up trait leaves its proficiency on the sheet', () => {
    const stays = (name: string, trait: string) => `${name}: gives up "${trait}", but the proficiency it gives stays: take it off the sheet by hand`;
    const [elf] = species('### Elf Variants', '**Drift.** You float. This trait replaces the Keen Senses trait.');
    expect(elf.warnings).toContain(stays('Drift Elf', 'Keen Senses'));
    const [own] = species('## Testkin', '### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '**Soft Step.** You have proficiency in the Stealth skill.', '**Night Eyes.** You see well.',
      '### Testkin Variants', '**Loud.** You roar. This trait replaces the Soft Step trait.', '**Blind.** You hear. This trait replaces the Night Eyes trait.');
    expect(own.warnings.filter((w) => w.includes('gives up'))).toEqual([stays('Loud Testkin', 'Soft Step')]);
  });

  it('keeps the first 20 subspecies and names the rest', () => {
    const [row] = species('### Tiefling Variants', ...Array.from({ length: 22 }, (_, i) => `**Spark ${String.fromCharCode(65 + i)}.** This trait replaces the Infernal Legacy trait.`));
    expect(row.data.subspecies).toHaveLength(20);
    expect(row.featureTexts['Spark U']).toBeUndefined();
    expect(row.warnings).toContain('22 subraces, over the limit of 20: not stored: Spark U Tiefling, Spark V Tiefling');
  });

  it('still says that an ordinary subrace has no text', () => {
    const [row] = species('## Testkin', '### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '#### Reed Testkin', '**Reed Step.** You cross reeds.');
    expect(row.warnings).toContain('"Reed Testkin": No text');
  });

  it.each([
    "You may take this in place of Infernal Legacy's rebuke.",
    "This trait replaces the Infernal Legacy trait's rebuke.",
    'You forgo the Hellish Rebuke spell of the Infernal Legacy trait.',
    "You can forgo Infernal Legacy's rebuke.",
  ])('takes no trait for a part of one: %s', (said) => {
    const [bold] = species('### Tiefling Variants', `**Spark.** ${said}`);
    const [prose] = species('### Tiefling Variants', said);
    for (const [row, name] of [[bold, 'Spark Tiefling'], [prose, 'Variant Tiefling']] as const) {
      expect(row.data.subspecies.map((s) => [s.name, s.replacesTraits])).toEqual([[name, []]]);
      expect(row.warnings).toContain(`${name}: no whole trait read as given up: both are on the sheet`);
    }
  });

  /** Each variant's name and the traits it gives up. */
  const trades = (row: ReturnType<typeof species>[number]) => row.data.subspecies.map((s) => [s.name, s.replacesTraits]);
  const LEAD = '**Heritage.** Forgo Skill Versatility and choose one of these:';
  const WINGED = '**Winged.** You fly. This trait replaces the Fey Ancestry trait.';

  it.each([
    ['a nested list', `- ${LEAD}\n  ${OPTIONS.join('\n  ')}\n- ${WINGED}`],
    ['a list that lost its indent', `- ${LEAD}\n${OPTIONS.join('\n')}\n- ${WINGED}`],
    ['bold paragraphs', [LEAD, ...OPTIONS.map((o) => o.slice(2)), WINGED].join('\n\n')],
    ['bold paragraphs after "the following."', [LEAD.replace('these:', 'the following. You keep it.'), ...OPTIONS.map((o) => o.slice(2)), WINGED].join('\n\n')],
  ])('keeps the options below a bold trade in its text: %s', (_how, box) => {
    const [row] = species('### Half-Elf Variants', box);
    expect(trades(row)).toEqual([['Heritage Half-Elf', ['Skill Versatility']], ['Winged Half-Elf', ['Fey Ancestry']]]);
    expect(row.data.subspecies[0]).toMatchObject(NOTHING);
    expect(row.featureTexts.Heritage).toMatch(/\*\*Swim\.\*\*[^]*\*\*Sneak\.\*\*/);
    expect(row.warnings).toEqual([ALONE, byHand('Heritage Half-Elf')]);
  });

  it('keeps the options below a trade of a part, and trades nested below words on all of them', () => {
    const part = LEAD.replace('Skill Versatility', "Fey Ancestry's ward");
    for (const box of [`- ${part}\n  ${OPTIONS.join('\n  ')}`, [part, ...OPTIONS.map((o) => o.slice(2))].join('\n\n')]) {
      const [row] = species('### Half-Elf Variants', box);
      expect(trades(row)).toEqual([['Heritage Half-Elf', []]]);
      expect(row.featureTexts.Heritage).toContain('**Sneak.**');
    }
    const [nested] = species('### Half-Elf Variants', `- **Gifts.** Each is taken in place of a trait:\n  - ${WINGED}\n  - **Tail.** You have a tail. This trait replaces the Darkvision trait.`);
    expect(trades(nested)).toEqual([['Gifts Half-Elf', []], ['Winged Half-Elf', ['Fey Ancestry']], ['Tail Half-Elf', ['Darkvision']]]);
  });

  it.each([
    '**Heritage.** You forgo Skill Versatility. You swim.',
    '**Heritage.** Forgo Skill Versatility and gain one of these: keen ears or a swimming speed.',
    `${LEAD}\n- Keen ears.\n- A swimming speed.`,
  ])('takes no trait after a finished trade for an option of it: %s', (trade) => {
    const [row] = species('### Half-Elf Variants', trade, '**Looks.** You look odd.');
    expect(row.featureTexts.Heritage).not.toContain('odd');
    expect(row.warnings).toContain('"Looks" of the Half-Elf variants replaces no trait: not stored');
  });

  it('reads a trade said below its options', () => {
    for (const list of [OPTIONS.join('\n'), OPTIONS.map((o) => o.slice(2)).join('\n\n')]) {
      const [row] = species('### Half-Elf Variants', 'Take one of these:', list, 'Either is in place of Skill Versatility.');
      expect(trades(row)).toEqual([['Variant Half-Elf', ['Skill Versatility']]]);
      expect(row.featureTexts['Half-Elf Variant']).toContain('**Swim.**');
    }
  });

  const INCREASE = 'This trait replaces the Ability Score Increase trait.';
  it.each([
    'Your Strength score increases by 2, or your Dexterity score increases by 2.',
    'Your Strength or Dexterity score increases by 2.',
    'Choose one of these:\n- Your Strength score increases by 2.\n- Your Dexterity score increases by 2.',
    'Your Strength score increases by 2; or you gain a feat.',
    'Your Strength score increases by 2. Or you gain a feat.',
    'Your Strength score increases by 2, and you glow, or you gain a feat.',
  ])('marks a variant whose increase is a pick, so that no builder takes it unasked: %s', (said) => {
    const [row] = species('### Tiefling Variants', `**Wild.** ${said} ${INCREASE}`);
    expect(row.data.subspecies).toMatchObject([{ ...NOTHING, name: 'Wild Tiefling', replacesTraits: [] }]);
    expect(row.data.subspecies[0].replacesAbilityBonuses).toBeUndefined();
    expect(row.featureTexts['Wild Tiefling']).toContain('Strength');
    expect(row.warnings).toContain(byHand('Wild Tiefling'));
  });

  it.each([
    'Your Dexterity score increases by 2. You glow in dim light or darkness.',
    'Your Dexterity score increases by 2, and you glow in dim light or darkness.',
    'Instead of the usual increase, your Dexterity score increases by 2.',
    'Your Dexterity score increases by 2. You take half damage instead of full damage.',
  ])('keeps an increase beside an "or" that is no pick: %s', (said) => {
    const [row] = species('### Tiefling Variants', `**Wild.** ${said} ${INCREASE}`);
    expect(row.data.subspecies).toMatchObject([{ abilityBonuses: [{ ability: 'dexterity', value: 2 }], replacesAbilityBonuses: true }]);
    expect(row.warnings).toEqual([ALONE]);
  });

  it.each([
    'gain 2 of these. You have proficiency in the Stealth skill.',
    'gain four of the following. You have proficiency in the Stealth skill.',
    'gain this. You have proficiency in the Stealth skill, whichever skills you have.',
    'gain this. You have proficiency in the Stealth skill if you prefer it.',
    'gain this. The game master decides whether you have proficiency in the Stealth skill. You have proficiency in the Stealth skill.',
    'gain this. You have proficiency in the Stealth skill. You may have a swimming speed instead.',
    'gain this. You have proficiency in the Stealth skill. Instead, you may have a swimming speed.',
    'gain this. You have proficiency in the Stealth skill. You can gain a feat instead of this.',
  ])('grants nothing of a pick in other words: %s', (said) => {
    const [row] = species('### Half-Elf Variants', `**Heritage.** You forgo Skill Versatility and ${said}`);
    expect(row.data.subspecies).toMatchObject([NOTHING]);
    expect(row.warnings).toContain(byHand('Heritage Half-Elf'));
  });

  it.each([
    'You forgo Skill Versatility and instead have proficiency in the Stealth skill.',
    'You forgo Skill Versatility. Instead, you have proficiency in the Stealth skill.',
    'You forgo Skill Versatility. Instead, you can breathe water. You have proficiency in the Stealth skill.',
    'You forgo Skill Versatility. You have proficiency in the Stealth skill. You take half damage instead of full damage.',
    'You forgo Skill Versatility. You have proficiency in the Stealth skill. You can breathe water instead of air.',
  ])('still grants a skill beside an "instead" that is no pick: %s', (said) => {
    const [row] = species('### Half-Elf Variants', `**Scout.** ${said}`);
    expect(row.data.subspecies).toMatchObject([{ skills: ['Stealth'] }]);
    expect(row.warnings).toEqual([ALONE]);
  });

  it('keeps variants apart whose names or traits are the same once cut', () => {
    const long = `Keeper of the ${'Old '.repeat(40)}`;
    const [row] = species('### Tiefling Variants', `**${long}Lanterns.** You glow. This trait replaces the Darkvision trait.`, `**${long}Bells.** You ring. This trait replaces the Infernal Legacy trait.`);
    const [first, second] = row.data.subspecies;
    expect(second.name).toBe(`${long.slice(0, 58).trim()} 2`);
    expect(row.warnings).toContain(`"${first.name}" is the name of more than one subspecies: one is stored as "${second.name}"`);
    expect([row.featureTexts[first.traits[0]], row.featureTexts[second.traits[0]]]).toEqual([expect.stringContaining('You glow.'), expect.stringContaining('You ring.')]);
  });

  it('keeps the text of a trait beside that of a variant of its name', () => {
    const variant = 'You see 120 feet. This trait replaces the Night Eyes trait.';
    const [row] = species('## Testkin', '### Testkin Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '**Night Eyes.** You see well.', '### Testkin Variants', `**Night Eyes.** ${variant}`);
    expect(row.data.subspecies[0].traits).toEqual(['Night Eyes Testkin: Night Eyes']);
    expect(row.featureTexts).toMatchObject({ 'Night Eyes': 'You see well.', 'Night Eyes Testkin: Night Eyes': variant });
    // The species' own text stands in the SRD's row, which the builder puts first.
    const [alone] = species('### Tiefling Variants', '**Darkvision.** You see within 120 feet. This trait replaces the Darkvision trait.');
    expect(alone.data.subspecies).toMatchObject([{ darkvision: 120, traits: ['Darkvision Tiefling: Darkvision'] }]);
  });

  it('warns of every text of a variants box that is not stored', () => {
    const [row] = species('### Half-Elf Variants', 'Your half-elf can forgo Darkvision and glow.', WINGED, 'and so the lore goes on.', 'More lore.');
    expect(trades(row)).toEqual([['Winged Half-Elf', ['Fey Ancestry']]]);
    expect(row.warnings).toEqual([
      'Beside the Half-Elf variants, not stored: "and so the lore goes on. More lore."',
      'Above the Half-Elf variants, not stored: "Your half-elf can forgo Darkvision and glow."',
      ALONE,
    ]);
  });

  it('keeps lettered options', () => {
    const [lettered] = species('### Half-Elf Variants', LEAD, 'a. **Swim.** You swim.', 'b. **Sneak.** You sneak.');
    expect(lettered.featureTexts.Heritage).toMatch(/a\. \*\*Swim\.\*\*[^]*b\. \*\*Sneak/);
  });

  it('reads a list set with "•"', () => {
    const [dots] = species('### Half-Elf Variants', `• ${WINGED}\n• **Tail.** You have a tail. This trait replaces the Darkvision trait.`);
    expect(trades(dots)).toEqual([['Winged Half-Elf', ['Fey Ancestry']], ['Tail Half-Elf', ['Darkvision']]]);
  });

  it('keeps the rows of a table', () => {
    const table = '| d4 | Gift |\n|---|---|\n| 1 | Ears |';
    const [tabled] = species('### Half-Elf Variants', '**Heritage.** You forgo Skill Versatility and roll', table, 'The gift stays.');
    expect(tabled.featureTexts.Heritage).toBe(`You forgo Skill Versatility and roll\n\n${table}\n\nThe gift stays.`);
  });

  it('leaves a variants heading that trades nothing', () => {
    expect(species('## Weather Variants', 'It rains more in autumn.')).toEqual([]);
    expect(species('## Resting Variants', 'A nap in place of a long rest.')).toEqual([]);
  });

  it('adds a language an Extra Language trait names, and not one it lets the player choose', () => {
    const traits = ['**Size.** Your size is Medium.', '**Speed.** 30 feet.'];
    const [named, chosen] = species(
      '### Reedfolk', '#### Reedfolk Traits', ...traits, '**Languages.** You can speak Common.', '**Extra Language.** You can speak, read, and write Aquan. Traders there know Elvish or Dwarvish by choice.',
      '### Mossfolk', '#### Mossfolk Traits', ...traits, '**Languages.** You can speak Common.', '**Extra Language.** You can speak one extra language of your choice, such as Dwarvish or Elvish.',
    );
    expect(named.data.languages).toEqual(['Common', 'Aquan']);
    expect(chosen.data.languages).toEqual(['Common']);
    expect(chosen.data.languageChoices).toBe(1);
  });

  it("gives a species that leans on the document's rules the rules' languages", () => {
    const [lineage, own] = species(
      '## Ability Score Increases', 'Increase one score by 2 and a different score by 1, or three different scores by 1.',
      '## Languages', 'Your character can speak, read, and write Common and one other language.',
      '### Reedfolk', '#### Reedfolk Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.',
      '### Mossfolk', '#### Mossfolk Traits', '**Size.** Your size is Medium.', '**Speed.** 30 feet.', '**Languages.** You can speak Elvish.',
    );
    expect(lineage.data).toMatchObject({ flexibleAbilities: true, languages: ['Common'], languageChoices: 1 });
    expect(own.data.languages).toEqual(['Elvish']);
    expect(own.data.languageChoices).toBeUndefined();
  });

  it("reads the feat a background's feature gives", () => {
    const file = ['## Reed Student', '**Skill Proficiencies:** Nature, Survival', '### Feature: Reed Initiate', 'You gain the Reed Initiate feat and must pick a', 'pond within it.'].join('\n\n');
    expect(entries(readOptionMarkdown('background', file)).map((r) => CreateBackgroundSchema.parse(r.entry).data.feat)).toEqual(['Reed Initiate']);
    const twice = file.replace('within it.', 'or a river within it. If you already have the Reed Initiate feat, you gain another of your choice.');
    expect(entries(readOptionMarkdown('background', twice)).map((r) => [CreateBackgroundSchema.parse(r.entry).data.feat, r.warnings])).toEqual([['Reed Initiate', []]]);
    const long = file.replace('the Reed Initiate feat', 'the Keeper of the Reeds feat');
    expect(entries(readOptionMarkdown('background', long)).map((r) => CreateBackgroundSchema.parse(r.entry).data.feat)).toEqual(['Keeper of the Reeds']);
  });

  it.each(['whichever pond you come from', 'and the DM decides which pond taught you', 'and prefer the quiet'])('keeps a background\'s one feat beside words that offer no other: %s', (said) => {
    const file = ['## Reed Student', '**Skill Proficiencies:** Nature, Survival', '### Feature: Reed Initiate', `You gain the Reed Initiate feat, ${said}.`].join('\n\n');
    expect(entries(readOptionMarkdown('background', file)).map((r) => [CreateBackgroundSchema.parse(r.entry).data.feat, r.warnings])).toEqual([['Reed Initiate', []]]);
  });

  it.each(['the Reed Initiate feat or the Pond Adept feat', 'the Reed Initiate or Pond Adept feat', 'the Reed Initiate feat or another feat of your choice',
    'the Reed Initiate feat or Pond Adept', 'the Reed Initiate feat or one of your choice', 'the Reed Initiate feat (or Pond Adept)', 'the Reed Initiate feat, the Pond Adept feat, or a boon',
    'the Reed Initiate feat. You can take the Pond Adept feat instead'])('gives no feat where the background offers several: %s', (said) => {
    const [row] = entries(readOptionMarkdown('background', ['## Reed Student', '**Skill Proficiencies:** Nature, Survival', '### Feature: Reed Lore', `You gain ${said}.`].join('\n\n')));
    expect(CreateBackgroundSchema.parse(row.entry).data.feat).toBeUndefined();
    expect(row.warnings).toEqual([expect.stringMatching(/^Feat: more than one is named, none is stored: /)]);
  });
});

it.each([['2014', 'race', 'subraces'], ['2024', 'species', 'subspecies']])('warns in the words of the %s rules', (edition, one, subs) => {
  const said = (...parts: string[]) => readOptionMarkdown('species', parts.join('\n\n'), { edition }).flatMap((r) => (r.status === 'skipped' ? [r.reason] : r.warnings));
  expect(said('## Wisp', 'They glow.')).toEqual([`No "… Traits" heading below it: not a ${one}`]);
  expect(said('## Wisp', '### Wisp Traits', '**Glow.** You glow.')).toContain(`This does not look like a ${one}: no ability score increase, size, speed or age was read`);
  expect(said('## Wisp', '### Wisp Traits')).toContain(`No traits, size or speed: an empty ${one} is not imported`);
  expect(originWords(edition).subMany).toBe(subs);
});
