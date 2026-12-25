/**
 * What a Markdown file says of its creatures outside their stat blocks (statblockMarkdown.ts, assignLore): lairs and
 * the words on groups, kinds and single creatures. Every creature and text here is invented for these tests.
 */

import { readStatBlockMarkdown } from '../statblockMarkdown';

const LEGENDARY = '\n**Legendary Actions**\n\nIt can take 1 legendary action.\n\n**Glide.** It flies up to its speed.\n';

const block = (name: string, more = '') => `### ${name}

*Large monstrosity, unaligned*

**Armor Class** 14

**Hit Points** 45 (6d10 + 12)

**Speed** 30 ft., fly 60 ft.

| STR | DEX | CON | INT | WIS | CHA |
|-----|-----|-----|-----|-----|-----|
| 16 (+3) | 12 (+1) | 14 (+2) | 8 (-1) | 10 (+0) | 9 (-1) |

**Challenge** 3 (700 XP)

**Actions**

**Bite.** Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d10 + 3) piercing damage.
${more}`;
const legendary = (name: string, more = '') => block(name, LEGENDARY + more);

const LAIR_LISTS = `#### Lair Actions

On initiative count 20 the owner uses one of these:

- Soot falls from the roof.
- The floor hums.

#### Regional Effects

The land around it changes:

- Lamps burn low within 1 mile.

If the owner dies, these effects fade.
`;
const LAIR_ACTIONS = [{ name: 'Lair Actions', description: 'On initiative count 20 the owner uses one of these:\n- Soot falls from the roof.\n- The floor hums.' }];
const REGIONAL = [{ name: 'Regional Effects', description: 'The land around it changes:\n- Lamps burn low within 1 mile.\nIf the owner dies, these effects fade.' }];

/** Each creature of a file by its name. */
function read(parts: string[], options = {}) {
  const { rows } = readStatBlockMarkdown(parts.join('\n\n'), options);
  return Object.fromEntries(rows.flatMap((r) => (r.status === 'creature' ? [[r.name, { ...r.creature.statBlock, warnings: r.warnings }]] : [])));
}
const descriptions = (parts: string[], options = {}) =>
  Object.fromEntries(Object.entries(read(parts, options)).map(([name, c]) => [name, c.description]));

describe('a lair', () => {
  it('goes to the legendary creatures of a whole printed group, which gets its lore in order', () => {
    const all = read([
      '## Gloomwings', 'All gloomwings hoard candles.',
      '#### Ashen Gloomwing', 'Ashen ones are grey.',
      '#### Gilded Gloomwing', 'Gilded ones are vain.',
      "## A Gloomwing's Lair", 'They nest in belfries.', LAIR_LISTS,
      '#### Belfry Treasure', 'Candle ends fill the nest.',
      block('Young Ashen Gloomwing'), legendary('Adult Ashen Gloomwing', '\nThis one is old.\n'), legendary('Adult Gilded Gloomwing'),
    ]);
    expect(all['Young Ashen Gloomwing']).not.toHaveProperty('lairActions');
    expect(all['Young Ashen Gloomwing'].description).toBe('All gloomwings hoard candles.\n\nAshen ones are grey.');
    expect(all['Adult Ashen Gloomwing']).toMatchObject({
      lairActions: LAIR_ACTIONS,
      regionalEffects: REGIONAL,
      description: 'All gloomwings hoard candles.\n\nAshen ones are grey.\n\nThis one is old.\n\nThey nest in belfries.\n\nCandle ends fill the nest.',
    });
    expect(all['Adult Gilded Gloomwing']).toMatchObject({
      lairActions: LAIR_ACTIONS,
      description: 'All gloomwings hoard candles.\n\nGilded ones are vain.\n\nThey nest in belfries.\n\nCandle ends fill the nest.',
    });
    expect(Object.values(all).flatMap((c) => c.warnings)).toEqual([expect.stringMatching(/^Kept 1 paragraph after "Glide"/)]);
  });

  it.each([
    "## A Gloomwing's Lair", '#### The Gloomwing’s Lair', "## Gloomwings' Lair", "#### An Ashen Gloomwing's Lair", "## THE GLOOMWINGS' LAIR",
  ])('is read under "%s", before the blocks and after them', (heading) => {
    const lair = `${heading}\n\n${LAIR_LISTS}`;
    for (const file of [[lair, legendary('Ashen Gloomwing')], [legendary('Ashen Gloomwing'), lair], [legendary('Ashen Gloomwing'), '<!-- p. 8 -->', lair, block('Bell Ringer')]]) {
      const all = read(file);
      expect(all['Ashen Gloomwing']).toMatchObject({ lairActions: LAIR_ACTIONS, regionalEffects: REGIONAL, warnings: [] });
      expect(all['Bell Ringer'] ?? {}).not.toHaveProperty('lairActions');
    }
  });

  it('runs across page markers and rules, also between its introduction and its list', () => {
    const lists = LAIR_LISTS.replace('one of these:\n', 'one of these:\n\n<!-- p. 9 -->\n').replace('- The floor', '---\n\n- The floor').replace('burn low within', 'burn low\n\n<!-- p. 10 -->\n\nwithin');
    const all = read(["## A Gloomwing's Lair", lists, legendary('Gloomwing')]);
    expect(all.Gloomwing).toMatchObject({ lairActions: LAIR_ACTIONS, regionalEffects: REGIONAL, warnings: [] });
  });

  it('reads its sections as bold lines, with bullets of another sign and bold names, as one entry each', () => {
    const all = read(["## A Gloomwing's Lair\n\n**Lair Actions**\n\n* **Soot.** Soot falls.\n\n***Hum.*** The floor hums.\n\n**Regional Effects:**\n\nLamps burn low.", legendary('Gloomwing')]);
    expect(all.Gloomwing.lairActions).toEqual([{ name: 'Lair Actions', description: '- Soot. Soot falls.\nHum. The floor hums.' }]);
    expect(all.Gloomwing.regionalEffects).toEqual([{ name: 'Regional Effects', description: 'Lamps burn low.' }]);
  });

  it('goes to two creatures whose names only end in its name', () => {
    const all = read(["## A Wyrm's Lair", LAIR_LISTS, legendary('Old Emberwyrm'), legendary('Old Frostwyrm'), legendary('Wyrmling Keeper')]);
    expect(Object.keys(all).filter((name) => all[name].lairActions)).toEqual(['Old Emberwyrm', 'Old Frostwyrm']);
  });

  it('is the greater kind\'s own where it has one, the longest name winning', () => {
    const greater = '#### Lair Actions\n\n- The greater one sings.';
    const all = read(['## Gloomwings', "#### A Gloomwing's Lair", 'Belfries.', LAIR_LISTS, "#### A Dread Gloomwing's Lair", 'Bell pits.', greater, legendary('Old Gloomwing'), legendary('Old Dread Gloomwing')]);
    expect(all['Old Gloomwing']).toMatchObject({ lairActions: LAIR_ACTIONS, description: 'Belfries.' });
    expect(all['Old Dread Gloomwing']).toMatchObject({ lairActions: [{ name: 'Lair Actions', description: '- The greater one sings.' }], description: 'Bell pits.' });
    expect(all['Old Dread Gloomwing']).not.toHaveProperty('regionalEffects');
  });

  it('goes, where none is legendary, to the creature of just its name', () => {
    const all = read(["## The Gloomwing's Lair", LAIR_LISTS, block('Young Gloomwing'), block('Gloomwing')]);
    expect(all['Young Gloomwing']).not.toHaveProperty('lairActions');
    expect(all.Gloomwing).toMatchObject({ lairActions: LAIR_ACTIONS });
  });

  it('gives way, section by section, to one read after the block itself', () => {
    const all = read(["## A Gloomwing's Lair", LAIR_LISTS, legendary('Gloomwing', '\n**Lair Actions**\n\nThe walls lean in.\n'), legendary('Pale Gloomwing')]);
    expect(all.Gloomwing).toMatchObject({ lairActions: [{ name: 'Lair Actions', description: 'The walls lean in.' }], regionalEffects: REGIONAL });
    expect(all['Pale Gloomwing']).toMatchObject({ lairActions: LAIR_ACTIONS });
  });

  it('ends at a ### heading, whose words stay out, and keeps words on a creature apart', () => {
    const all = read(["## A Gloomwing's Lair", 'Belfries.', '#### Pale Gloomwing', 'Pale ones moult.', '### A Sidebar', 'Not on them.', '#### Regional Effects', 'Not theirs.', legendary('Old Gloomwing'), legendary('Pale Gloomwing')]);
    expect(all['Old Gloomwing'].description).toBe('Belfries.');
    expect(all['Pale Gloomwing'].description).toBe('Pale ones moult.\n\nBelfries.');
    expect(all['Old Gloomwing']).not.toHaveProperty('regionalEffects');
  });

  it('is left out with a warning where no creature has its name, before the blocks and after them', () => {
    const lair = `## A Moth Queen's Lair\n\n${LAIR_LISTS}`;
    const warning = 'Left out the introduction under "A Moth Queen\'s Lair": the heading does not say which creatures it describes';
    for (const file of [[lair, legendary('Gloomwing')], [legendary('Gloomwing'), lair]]) {
      expect(read(file).Gloomwing).toMatchObject({ warnings: [warning] });
      expect(read(file).Gloomwing).not.toHaveProperty('lairActions');
    }
    expect(read([legendary('Gloomwing'), lair.replace('## A', '#### A')]).Gloomwing.warnings).toEqual([expect.stringMatching(/^Stopped reading at line \d+: the text after it is left out$/)]);
  });

  it('cuts one too long for an entry', () => {
    const all = read(["## A Gloomwing's Lair\n\n#### Lair Actions", 'The lair hums. '.repeat(400), legendary('Gloomwing')]);
    expect(all.Gloomwing.lairActions?.[0].description).toHaveLength(5000);
    expect(all.Gloomwing.warnings).toEqual(['"Lair Actions": cut to 5000 characters']);
  });
});

describe('the words on a group, a kind or a creature', () => {
  it('go to a group whose members share no word with its name', () => {
    expect(descriptions(['## Hollow Servants', 'They serve an empty throne.', block('Lantern Bearer'), block('Bell Ringer'), '## Others', block('Reed Stalker')])).toEqual({
      'Lantern Bearer': 'They serve an empty throne.', 'Bell Ringer': 'They serve an empty throne.', 'Reed Stalker': undefined,
    });
  });

  it('stop at the first unrelated block that has a heading of its own, wherever that stands', () => {
    const all = descriptions(['## Gloomwings', 'They hoard candles.', block('Ashen Gloomwing'), block('Candle Mite'), block('Bell Ringer'), block('Reed Stalker'), block('Pale Gloomwing'), '## Bell Ringer', 'Ringers are deaf.']);
    expect(all).toEqual({
      'Ashen Gloomwing': 'They hoard candles.', 'Candle Mite': 'They hoard candles.', 'Bell Ringer': 'Ringers are deaf.', 'Reed Stalker': undefined, 'Pale Gloomwing': 'They hoard candles.',
    });
  });

  it('go, after the kind\'s blocks, to that kind and not to the later one', () => {
    const all = read([block('Young Gloomwing'), legendary('Old Gloomwing'), '## Gloomwings', 'They hoard candles.', "## A Gloomwing's Lair", 'Belfries.', LAIR_LISTS, block('Bell Ringer'), '## Bell Ringers', 'Ringers are deaf.']);
    expect(all['Young Gloomwing'].description).toBe('They hoard candles.');
    expect(all['Old Gloomwing']).toMatchObject({ description: 'They hoard candles.\n\nBelfries.', lairActions: LAIR_ACTIONS });
    expect(all['Bell Ringer'].description).toBe('Ringers are deaf.');
    expect(Object.values(all).flatMap((c) => c.warnings)).toEqual([]);
  });

  it('go to a group where one that holds its name follows, not to one of another kind in an earlier chapter', () => {
    expect(descriptions(['## Riders', block('Giant Moth Rider'), '## Giants', 'They are tall.', block('Hill Giant'), block('Bell Ringer')])).toEqual({
      'Giant Moth Rider': undefined, 'Hill Giant': 'They are tall.', 'Bell Ringer': 'They are tall.',
    });
  });

  it('go to those that hold the heading\'s name alone where they all stand before it, though they be of another kind', () => {
    expect(descriptions([block('Moth Servant'), '## Servants', 'They serve an empty throne.', block('Bell Ringer')])).toEqual({
      'Moth Servant': 'They serve an empty throne.', 'Bell Ringer': undefined,
    });
  });

  it('under a #### heading reach, outside its chapter, only names that begin with it', () => {
    const file = ['## Wings', '#### Duskwing', 'Dusk.', '#### Limbs', 'Arms.', block('Pale Duskwing'), '## Others', block('Duskwing Moth'), block('Old Duskwing'), block('Swarm of Wooden Limbs')];
    expect(descriptions(file)).toEqual({ 'Pale Duskwing': 'Dusk.', 'Duskwing Moth': 'Dusk.', 'Old Duskwing': undefined, 'Swarm of Wooden Limbs': undefined });
  });

  it('go, in a chapter without blocks, to those after it with its name as a tag of their type, up to the next #', () => {
    const tagged = (name: string, tag: string) => block(name).replace('monstrosity', `fiend (${tag})`);
    const file = ['# Beings', '## Demons', 'They burn.', '## Ash Lord', tagged('Ash Lord', 'demon'), '## Bell Ringer', tagged('Bell Ringer', 'devil'), '## Cinder', tagged('Cinder', 'shapechanger, demon'), '# More', tagged('Dross', 'demon')];
    const all = read(file);
    expect(Object.fromEntries(Object.entries(all).map(([n, c]) => [n, c.description]))).toEqual({ 'Ash Lord': 'They burn.', 'Bell Ringer': undefined, Cinder: 'They burn.', Dross: undefined });
    expect(Object.values(all).flatMap((c) => c.warnings)).toEqual([]);
    const none = read(file.map((part) => part.replace('demon)', 'imp)')));
    expect(none['Ash Lord'].warnings).toEqual(['Left out the introduction under "Demons": the heading does not say which creatures it describes']);
    expect(Object.values(none).every((c) => c.description === undefined)).toBe(true);
  });

  it('do not go by the tag of a type where the chapter has blocks of its own', () => {
    const tagged = (name: string) => block(name).replace('monstrosity', 'fiend (demon)');
    expect(descriptions(['## Demons', 'They burn.', tagged('Ash Lord'), '## Cinder', tagged('Cinder')])).toEqual({ 'Ash Lord': 'They burn.', Cinder: undefined });
  });

  it('are named in one line where several chapters before a block go to nobody', () => {
    const rules = ['Travel', 'Weather', 'Food', 'Sleep'].flatMap((title) => [`## ${title}`, 'Words.']);
    expect(read([...rules, '## Ringers', block('Bell Ringer'), block('Reed Stalker')])['Bell Ringer'].warnings)
      .toEqual(['Left out the introductions under 4 headings that do not say which creatures they describe: "Travel", "Weather", "Food" and more']);
  });

  it('are counted once where the file repeats them, so that what follows is not lost', () => {
    const long = 'They hoard candles. '.repeat(150).trim();
    expect(descriptions([...Array.from({ length: 10 }, () => `#### Gloomwing\n\n${long}`), '#### Gloomwing', 'The last word.', block('Gloomwing')])).toEqual({ Gloomwing: `${long}\n\nThe last word.` });
  });

  it.each(['# Bell Ringer', '## BELL RINGER', '#### Bell Ringer'])('go under "%s" to that creature alone, before its block and after it', (heading) => {
    const own = `${heading}\n\nRingers are deaf.`;
    const ringer = block('Bell Ringer', '\nThis one hums.\n');
    expect(descriptions([own, ringer, block('Reed Stalker')])).toEqual({ 'Bell Ringer': 'Ringers are deaf.\n\nThis one hums.', 'Reed Stalker': undefined });
    expect(descriptions([ringer, own, block('Reed Stalker')])).toEqual({ 'Bell Ringer': 'This one hums.\n\nRingers are deaf.', 'Reed Stalker': undefined });
  });

  it.each([
    ['Harpies', 'Marsh Harpy'], ['Witches', 'Reed Witch'], ['The Gloomwings (Moth Kin)', 'Ashen Gloomwing'], ['Gloomwing', 'Swarm of Gloomwings'], ['Wyrms', 'Emberwyrm'],
  ])('under "%s" are on "%s"', (heading, name) => {
    expect(descriptions([`#### ${heading}`, 'Words.', block(name), block('Bell Ringer')])).toEqual({ [name]: 'Words.', 'Bell Ringer': undefined });
  });

  it('are not on a creature whose name only starts with the heading\'s, or holds it inside a word', () => {
    expect(descriptions(['#### Wyrm', 'Words.', block('Wyrmling'), block('Wyr')])).toEqual({ Wyrmling: undefined, Wyr: undefined });
  });

  it('run across a page marker and a rule, and stop at a heading of any level', () => {
    expect(descriptions(['## Gloomwings', 'One.', '<!-- p. 3 -->', 'Two.', '---', 'Three.', '##### Diet', 'Left out.', block('Gloomwing')])).toEqual({ Gloomwing: 'One.\n\nTwo.\n\nThree.' });
  });

  it('come in the order group, kind, creature, wherever they stand, and none twice', () => {
    const file = ['#### Gloomwing', 'A kind.', '## Gloomwings', 'A group.', 'A kind.', block('Old Ashen Gloomwing', '\nIts own.\n'), '#### Old Ashen Gloomwing', 'Its own.', 'More.', '#### Ashen Gloomwing', 'A closer kind.'];
    expect(descriptions(file)).toEqual({ 'Old Ashen Gloomwing': 'A group.\n\nA kind.\n\nA closer kind.\n\nIts own.\n\nMore.' });
  });

  it('are collected from the whole file where only a part\'s blocks are read', () => {
    const file = ['## Gloomwings', 'They hoard candles.', "## A Gloomwing's Lair", LAIR_LISTS, '## Checked Blocks', legendary('Old Gloomwing'), '## Rest', block('Bell Ringer')];
    const all = read(file, { onlyUnderHeading: 'Checked Blocks' });
    expect(Object.keys(all)).toEqual(['Old Gloomwing']);
    expect(all['Old Gloomwing']).toMatchObject({ description: 'They hoard candles.', lairActions: LAIR_ACTIONS });
  });

  it('are left out with the warning where they name nobody, at the line they start', () => {
    const all = read([block('Bell Ringer'), '#### Bell Ringers', 'Ringers are deaf.', '#### Their Habits', 'They hum.']);
    const line = [block('Bell Ringer'), '#### Bell Ringers', 'Ringers are deaf.', ''].join('\n\n').split('\n').length;
    expect(all['Bell Ringer']).toMatchObject({ description: 'Ringers are deaf.', warnings: [`Stopped reading at line ${line}: the text after it is left out`] });
  });

  it('say nothing of a chapter of rules that no stat block follows', () => {
    expect(read(['## Travel', 'Roads are long.', '# Beasts', block('Bell Ringer')])['Bell Ringer']).toMatchObject({ warnings: [] });
  });

  it('are cut at the end, the lair\'s first, where they are too long', () => {
    const all = read(['## Gloomwings', 'They hoard candles. '.repeat(490).trim(), "## A Gloomwing's Lair", 'Belfries are cold. '.repeat(50).trim(), legendary('Gloomwing')]);
    expect(all.Gloomwing.description).toHaveLength(10000);
    expect(all.Gloomwing.description).toMatch(/^They hoard/);
    expect(all.Gloomwing.warnings).toEqual(['Description: cut to 10000 characters']);
  });
});

describe('optional rules under a "Variant:" heading', () => {
  const group = [
    '## Gloomwings', 'They hoard candles.',
    '### Variant: Moulting', 'A moulting one sheds wax.', '<!-- p. 4 -->', 'It lasts a week.',
    '#### Variant: Ashen Hunger', '**Hunger.** It eats light.', '**Lair Actions**', '***Soot Breath (Recharge 6).*** It breathes soot.',
    "## A Gloomwing's Lair", 'Belfries.', LAIR_LISTS,
    block('Ashen Gloomwing', '\nIts own words.\n'), legendary('Gilded Gloomwing'),
  ];

  it('go last into the description, a group\'s to all of it and one creature\'s to that one, as text alone', () => {
    const all = read(group);
    const moulting = '**Variant: Moulting**\n\nA moulting one sheds wax.\n\nIt lasts a week.';
    expect(all['Ashen Gloomwing'].description).toBe(`They hoard candles.\n\nIts own words.\n\n${moulting}\n\n**Variant: Ashen Hunger**\n\n**Hunger.** It eats light.\n\n**Lair Actions**\n\n***Soot Breath (Recharge 6).*** It breathes soot.`);
    expect(all['Gilded Gloomwing'].description).toBe(`They hoard candles.\n\nBelfries.\n\n${moulting}`);
    for (const c of Object.values(all)) {
      expect(c.actions?.map((a) => a.name)).toEqual(['Bite']);
      expect(c).not.toHaveProperty('traits');
    }
    expect(all['Ashen Gloomwing']).not.toHaveProperty('lairActions');
    expect(all['Gilded Gloomwing'].lairActions).toEqual(LAIR_ACTIONS);
    expect(readStatBlockMarkdown(group.join('\n\n')).rows.map((r) => r.name)).toEqual(['Ashen Gloomwing', 'Gilded Gloomwing']);
  });

  it.each(['###', '####'])('stand after a block too (%s), also where the title reads like a section', (level) => {
    const all = read(['## Gloomwings', block('Ashen Gloomwing'), block('Pale Moth'), `${level} Variant: Pale Moth Actions`, '**Flutter.** It flutters.']);
    expect(all['Pale Moth']).toMatchObject({ description: '**Variant: Pale Moth Actions**\n\n**Flutter.** It flutters.', warnings: [] });
    expect(all['Pale Moth']).not.toHaveProperty('legendaryActions');
    expect(all['Ashen Gloomwing']).not.toHaveProperty('description');
  });

  it.each([
    ['Moth Gems', ['Red Moth', 'Moth Larva', 'Blue Moth'], ['Red Moth', 'Moth Larva', 'Blue Moth']],
    ['Moths of Wax', ['Red Moth', 'Bell Ringer'], ['Red Moth']],
    ['Psychic Gray Jelly', ['Gray Jelly', 'Jelly', 'Psychic Mite', 'Black Pudge'], ['Gray Jelly']],
    ['Gray Jelly', ['Gray Jelly', 'Old Gray Jelly', 'Gray Mite'], ['Gray Jelly', 'Old Gray Jelly']],
    ['Moth Dust', ['Moth', 'Moth Captain', 'Moth Scout', 'Bell Ringer'], ['Moth', 'Moth Captain', 'Moth Scout']],
    ['Sudden Rain', ['Gray Jelly', 'Bell Ringer'], ['Gray Jelly', 'Bell Ringer']],
  ])('"%s" in a group of %j are on %j', (title, names, takers) => {
    for (const heading of [`#### Variant: ${title}`, `### Variants: ${title}`, `### Sidebar: Variant: ${title}`]) {
      for (const file of [['## Damp Things', heading, 'It is odd.', ...names.map((n) => block(n))], ['## Damp Things', ...names.map((n) => block(n)), heading, 'It is odd.']]) {
        expect(Object.entries(descriptions(file)).filter(([, d]) => d).map(([n]) => n)).toEqual(takers);
      }
    }
  });

  it('go, where they name nobody, to the creature whose own #### heading is the nearest above in the chapter', () => {
    const file = ['## Moths', '#### Variant: First Rain', 'One.', '#### Duskmoth', '#### Dawnmoth', '#### Variant: Second Rain', 'Two.', block('Duskmoth'), block('Dawnmoth'), '## Ringers', '### Sidebar: Variant: Third Rain', 'Three.', block('Bell Ringer')];
    expect(descriptions(file)).toEqual({
      Duskmoth: '**Variant: First Rain**\n\nOne.', Dawnmoth: '**Variant: First Rain**\n\nOne.\n\n**Variant: Second Rain**\n\nTwo.', 'Bell Ringer': '**Variant: Third Rain**\n\nThree.',
    });
    expect(readStatBlockMarkdown(file.join('\n\n')).rows).toHaveLength(3);
  });

  it.each(['Rogue Wax Moths', 'Rogue Wax Moth'])('go to the whole group where the title "%s" has its name, not to the nearest #### heading', (title) => {
    const variant = `**Variant: ${title}**\n\nIt strays.`;
    expect(descriptions(['## Wax Moths', '#### Duskwing', `#### Variant: ${title}`, 'It strays.', '#### Dawnwing', block('Duskwing'), block('Dawnwing')])).toEqual({ Duskwing: variant, Dawnwing: variant });
  });

  it('are left out, and said so, where no heading above them and no name says whose they are', () => {
    const { rows } = readStatBlockMarkdown([block('Bell Ringer'), '### Variant: Moulting', 'It sheds wax.'].join('\n\n'));
    expect(rows.map((r) => [r.name, r.status])).toEqual([['Bell Ringer', 'creature'], ['Variant: Moulting', 'skipped']]);
    expect(read([block('Bell Ringer'), '#### Variant: Moulting', 'It sheds wax.'])['Bell Ringer'].warnings).toEqual([expect.stringMatching(/^Stopped reading/)]);
  });
});

describe('a match at the end of a word', () => {
  it.each(['## Archmage', '#### Archmages', "## An Archmage's Lair"])('is none for a creature the file has "%s" for', (heading) => {
    const all = descriptions(['## Casters', '#### Mage', 'Mages read.', block('Old Mage'), block('Hedgemage'), legendary('Archmage'), heading, 'Archmages teach.']);
    expect(all).toEqual({ Archmage: 'Archmages teach.', 'Old Mage': 'Mages read.', Hedgemage: 'Mages read.' });
  });

  it('is none for a lair of another chapter, and a match on whole words stays', () => {
    const all = read(['## Liches', "#### A Lich's Lair", LAIR_LISTS, '## Demilich', 'A skull.', legendary('Demilich'), '## Old Lich', 'A crown.', legendary('Old Lich'), legendary('Semilich')]);
    expect(Object.keys(all).filter((name) => all[name].lairActions)).toEqual(['Old Lich', 'Semilich']);
  });

  it('stands for a lair in the chapter of the block where the creature\'s own heading is in another', () => {
    const all = read(['## Moths', "#### A Moth's Lair", LAIR_LISTS, legendary('Duskmoth'), '## Duskmoth', 'Dusk.']);
    expect(all.Duskmoth).toMatchObject({ lairActions: LAIR_ACTIONS, description: 'Dusk.' });
  });

  it('stands for a lair in the chapter of the creature\'s own heading or block', () => {
    const lair = `#### A Moth's Lair\n\n${LAIR_LISTS}`;
    const blocks = [legendary('Duskmoth'), legendary('Dawnmoth')];
    for (const file of [['## Moths', lair, '#### Duskmoth', 'Dusk.', '#### Dawnmoth', 'Dawn.', ...blocks], ['## Moths', lair, '#### Duskmoth', 'Dusk.', '#### Dawnmoth', 'Dawn.', '## Blocks', ...blocks]]) {
      const all = read(file);
      expect(all.Duskmoth).toMatchObject({ lairActions: LAIR_ACTIONS, description: 'Dusk.' });
      expect(all.Dawnmoth).toMatchObject({ lairActions: LAIR_ACTIONS, description: 'Dawn.' });
    }
  });
});

describe('a large file', () => {
  it('is read in a time that does not grow with headings times blocks', () => {
    const headings = Array.from({ length: 30_000 }, (_, n) => `#### ${n % 3 ? `Topic ${n}` : 'Gloomwing'}\n\nW${n}.\n`);
    const blocks = Array.from({ length: 1_200 }, (_, n) => `### Gloomwing ${n}\n\n**Armor Class** 14\n\n**Hit Points** 45\n\n**Speed** 30 ft.\n\n| STR | DEX | CON | INT | WIS | CHA |\n|---|---|---|---|---|---|\n| 16 | 12 | 14 | 8 | 10 | 9 |\n`);
    const file = [...headings, ...blocks].join('\n');
    const start = Date.now();
    const { rows } = readStatBlockMarkdown(file);
    // Seconds on a developer's machine; the bound is for a loaded one.
    expect(Date.now() - start).toBeLessThan(15_000);
    expect(rows).toHaveLength(1_200);
    expect(rows.every((r) => r.status === 'creature' && r.creature.statBlock.description?.length === 10_000 && r.warnings.includes('Description: cut to 10000 characters'))).toBe(true);
  }, 60_000);

  it('looks for a name of many words in a title of many at once', () => {
    const start = Date.now();
    const words = (count: number) => Array.from({ length: count }, (_, n) => `w${n}x`).join(' ');
    readStatBlockMarkdown(['## Moths', `#### Variant: ${words(1_500)}`, 'Words.', block(`Moth ${words(1_000)}`), block('Red Moth')].join('\n\n'));
    expect(Date.now() - start).toBeLessThan(2_000);
  });

  it('reads a heading with a long run of spaces at once', () => {
    const start = Date.now();
    readStatBlockMarkdown(`## a${' '.repeat(200_000)}b\n\n#### (${' '.repeat(200_000)}x\n`);
    expect(Date.now() - start).toBeLessThan(5_000);
  });
});
