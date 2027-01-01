/**
 * The Item Library's Markdown reader. Every item here is invented for the
 * test; none is any book's.
 */

import { readItemMarkdown, readCost, SKIPPED_TABLE_NO_KIND, SKIPPED_SERVICE, SKIPPED_AFTER_ITEM } from '../itemMarkdown';

const items = (md: string) => readItemMarkdown(md).flatMap((r) => (r.status === 'item' ? [r] : []));

describe('tables', () => {
  const GEAR = [
    '## Tinker Supplies',
    '',
    '### Gnomish Armor Table',
    '',
    '| Armor | Cost | Armor Class (AC) | Strength | Stealth | Weight |',
    '| :--- | :--- | :--- | :---: | :--- | :--- |',
    '| **Light Armor** | | | | | |',
    '| Corkweave | 7 gp | 11 + Dex modifier | — | Disadvantage | 6 lb. |',
    '| *Heavy Armor* | | | | | |',
    '| Brass shell | 1,200 gp | 17 | Str 14 | Disadvantage | 70 lb. |',
    '| Shield | 10 gp | +2 | — | — | 6 lb. |',
    '',
    '### Gnomish Weapons Table',
    '',
    '| Name | Cost | Damage | Weight | Properties |',
    '| --- | --- | --- | --- | --- |',
    '| **Simple Melee Weapons** | | | | |',
    '| Cog flail | 4 sp | 1d6 bludgeoning | 1 1/2 lb. | Light, thrown (range 10/30) |',
    '',
    '### Gnomish Gear',
    '',
    '| Item | Cost | Weight | Item | Cost | Weight |',
    '| --- | --- | --- | --- | --- | --- |',
    '| **Springs** | | | Wind-up mouse | 2 cp | — |',
    '| Coil spring | 1 sp | 1/2 lb. | Barrel organ | $\\times 3$ | 5 lb. (full) |',
    '| Leaf spring | 2 sp | 1 lb. | | | |',
    '| Brass lens | 5 gp | — | | | |',
    '',
    '### Tinker Breakfasts',
    '',
    '| Item | Cost |',
    '| --- | --- |',
    '| Gear porridge | 3 cp |',
  ].join('\n');

  it('reads each row with the kind of the heading above and the subtype of the group row above', () => {
    const read = items(GEAR);
    const by = Object.fromEntries(read.map((r) => [r.name, r.item]));
    expect(by.Corkweave).toMatchObject({ kind: 'armor', subtype: 'Light Armor', costCp: 700, weightLb: 6, armorClass: '11 + Dex modifier', strengthReq: null, stealthDisadvantage: true });
    expect(by['Brass shell']).toMatchObject({ kind: 'armor', subtype: 'Heavy Armor', costCp: 120_000, strengthReq: 14 });
    expect(by.Shield).toMatchObject({ kind: 'shield', armorClass: '+2' });
    expect(by['Cog flail']).toMatchObject({ kind: 'weapon', subtype: 'Simple Melee Weapons', costCp: 40, weightLb: 1.5, damage: '1d6 bludgeoning', properties: ['Light', 'thrown (range 10/30)'] });
  });

  it('reads tables printed side by side as one per half, a group ending where the names stop running in order', () => {
    const by = Object.fromEntries(items(GEAR).map((r) => [r.name, r]));
    expect(by['Coil spring'].item).toMatchObject({ kind: 'gear', subtype: 'Springs', costCp: 10, weightLb: 0.5 });
    expect(by['Leaf spring'].item.subtype).toBe('Springs');
    expect(by['Brass lens'].item.subtype).toBeNull();
    expect(by['Wind-up mouse'].item).toMatchObject({ costCp: 2, weightLb: null, subtype: null });
    // A cost that is no price is stored as none, and said.
    expect(by['Barrel organ'].item).toMatchObject({ costCp: null, weightLb: 5 });
    expect(by['Barrel organ'].warnings).toEqual([expect.stringMatching(/^Cost "× 3" is no price/)]);
  });

  it('skips a table under a heading that names no kind of item, and says so', () => {
    const rows = readItemMarkdown(GEAR);
    expect(rows.find((r) => r.status === 'skipped')).toMatchObject({ name: 'Tinker Breakfasts', reason: SKIPPED_TABLE_NO_KIND });
    expect(rows.some((r) => r.name === 'Gear porridge')).toBe(false);
  });

  it('keeps a row out of order in its group when the group goes on below it, and skips a service priced per day', () => {
    const md = [
      '### Marsh Gear',
      '| Item | Cost | Weight |',
      '| --- | --- | --- |',
      '| **Reed pipes** | | |',
      '| Alto pipe | 2 gp | 1 lb. |',
      '| Tenor pipe | 3 gp | 1 lb. |',
      '| Bass pipe | 4 gp | 2 lb. |',
      '| Whistle pipe | 1 gp | — |',
      '| Bog boots | 1 gp | 3 lb. |',
      '| Bog boots, tall | 2 gp | 4 lb. |',
      '| Peat (per day) | 1 cp | 5 lb. |',
      '| Dock mooring (per day) | 5 sp | — |',
    ].join('\n');
    const read = readItemMarkdown(md);
    const sub = Object.fromEntries(read.flatMap((r) => (r.status === 'item' ? [[r.name, r.item.subtype]] : [])));
    expect(sub).toEqual({
      'Alto pipe': 'Reed pipes', 'Tenor pipe': 'Reed pipes', 'Bass pipe': 'Reed pipes', 'Whistle pipe': 'Reed pipes',
      'Bog boots': null, 'Bog boots, tall': null, 'Peat (per day)': null,
    });
    expect(read.find((r) => r.name === 'Dock mooring (per day)')).toMatchObject({ status: 'skipped', reason: SKIPPED_SERVICE });
  });

  it('reads coins to copper', () => {
    expect([readCost('5 cp'), readCost('3 sp'), readCost('2 ep'), readCost('1,500 gp'), readCost('1 pp'), readCost('—'), readCost('a favour')])
      .toEqual([5, 30, 100, 150_000, 1000, null, undefined]);
  });
});

describe('entries', () => {
  const ENTRIES = [
    '## ITEMS OF THE MARSH',
    '',
    'Some words about the marsh, no item.',
    '',
    '## LANTERN OF THE MOSS-KING',
    '',
    '*Wondrous item, uncommon (requires attunement by a druid)*',
    '',
    'It glows green.',
    '',
    '## Lantern Colours',
    '',
    '| d4 | Colour |',
    '| --- | --- |',
    '| 1 | Teal |',
    '',
    '## REED BLADE, +1, +2, OR +3',
    '',
    'Weapon (any sword), uncommon (+1), rare (+2), or very rare (+3)',
    '',
    'A blade of fused reeds.',
    '',
    '## BOG CHARM',
    '',
    '## Ring, rarity varies (requires attunement)',
    '',
    'A ring of peat.',
    '',
    '### Wobbling Barrel',
    '',
    '*Huge contraption, legendary*',
    '',
    'Rolls on its own.',
    '',
    '#### TOAD SHIELD',
    'Armor (shield), common',
    'It croaks.',
    '',
    '# Next Chapter',
    '',
    'Not the shield\'s.',
  ].join('\n');

  it('reads a heading followed by a type line as an item, its text up to the next entry', () => {
    const lantern = items(ENTRIES).find((r) => r.name === 'Lantern of the Moss-King')!;
    expect(lantern.item).toMatchObject({
      kind: 'wondrous', subtype: 'Wondrous item', rarity: 'uncommon', requiresAttunement: true, attunementNote: 'by a druid',
    });
    // The table under a heading of its own is the lantern's: no entry starts there.
    expect(lantern.item.description).toContain('It glows green.');
    expect(lantern.item.description).toContain('| 1 | Teal |');
    expect(lantern.warnings).toEqual([expect.stringMatching(/runs over 1 heading/)]);
  });

  it('stores several rarities, or rarity varies, as varies', () => {
    const by = Object.fromEntries(items(ENTRIES).map((r) => [r.name, r.item]));
    expect(by['Reed Blade, +1, +2, or +3']).toMatchObject({
      kind: 'weapon', subtype: 'Weapon (any sword), uncommon (+1), rare (+2), or very rare (+3)', rarity: 'varies', requiresAttunement: false,
    });
    expect(by['Bog Charm']).toMatchObject({ kind: 'ring', subtype: 'Ring, rarity varies', rarity: 'varies', requiresAttunement: true, attunementNote: null, description: 'A ring of peat.' });
  });

  it('reads a type line written as a heading', () => {
    expect(items(ENTRIES).find((r) => r.name === 'Bog Charm')?.item.description).toBe('A ring of peat.');
  });

  it('refuses an entry whose type line names no kind of item, which ends the entry before it', () => {
    const rows = readItemMarkdown(ENTRIES);
    expect(rows.find((r) => r.name === 'Wobbling Barrel')).toMatchObject({ status: 'error', errors: [expect.stringMatching(/no kind of item.*"Huge contraption"/)] });
    expect(items(ENTRIES).find((r) => r.name === 'Bog Charm')?.item.description).not.toContain('Rolls');
  });

  it('ends an entry at a shallower heading, and reads a shield', () => {
    const shield = items(ENTRIES).find((r) => r.name === 'Toad Shield')!;
    expect(shield.item).toMatchObject({ kind: 'shield', rarity: 'common', description: 'It croaks.' });
    expect(readItemMarkdown(ENTRIES).map((r) => r.name)).toEqual([
      'Lantern of the Moss-King', 'Reed Blade, +1, +2, or +3', 'Bog Charm', 'Wobbling Barrel', 'Toad Shield',
    ]);
  });

  it('reads a "+N" in the name as the bonus, none for a family of bonuses', () => {
    const md = ['## +2 Reed Blade', '*Weapon (any sword), rare*', 'Sharp.', '', '## Toad Shield, +1', '*Armor (shield), uncommon*', 'It croaks.'].join('\n');
    expect(items(md).map((r) => [r.name, r.item.bonus])).toEqual([['+2 Reed Blade', 2], ['Toad Shield, +1', 1]]);
    expect(items(ENTRIES).find((r) => r.name === 'Reed Blade, +1, +2, or +3')!.item.bonus).toBeNull();
    expect(items(ENTRIES).find((r) => r.name === 'Bog Charm')!.item.bonus).toBeNull();
  });
});

describe('a book whose headings are all of one level', () => {
  const BOOK = [
    '## MARSH LANTERN',
    '',
    'Wondrous item, common',
    '',
    'It glows.',
    '',
    '## BOG BEAD Potion, uncommon',
    '',
    'Tastes of peat.',
    '',
    '## REED ROD',
    '',
    'Rod. rare',
    '',
    'Bends in the wind.',
    '',
    '## MARSH LORE',
    '',
    'A section of rules after the last item, no item of its own.',
  ].join('\n');

  it('reads a name in capitals and its type line on one heading, and a full stop misread for the comma', () => {
    const by = Object.fromEntries(items(BOOK).map((r) => [r.name, r.item]));
    expect(by['Marsh Lantern'].description).toBe('It glows.');
    expect(by['Bog Bead']).toMatchObject({ kind: 'potion', subtype: 'Potion', rarity: 'uncommon', description: 'Tastes of peat.' });
    expect(by['Reed Rod']).toMatchObject({ kind: 'rod', rarity: 'rare' });
  });

  it('ends the last item at a heading of its level with text of its own, which it reports as skipped, or at a stop heading', () => {
    // Mistwarden, 2026-12-18: an item's text no longer runs on into the next heading of its level.
    const rows = readItemMarkdown(BOOK);
    expect(rows.find((r) => r.name === 'Reed Rod')).toMatchObject({ status: 'item', warnings: [], item: { description: 'Bends in the wind.' } });
    expect(rows.at(-1)).toEqual({ status: 'skipped', line: 17, name: 'Marsh Lore', reason: SKIPPED_AFTER_ITEM });
    const rod = readItemMarkdown(BOOK, { stopAtHeadings: ['marsh lore'] }).find((r) => r.name === 'Reed Rod');
    expect(rod).toMatchObject({ status: 'item', warnings: [], item: { description: 'Bends in the wind.' } });
    expect(readItemMarkdown(BOOK, { stopAtHeadings: ['marsh lore'] }).some((r) => r.name === 'Marsh Lore')).toBe(false);
  });
});

describe('what a book\'s conversion leaves in an entry', () => {
  it('leaves out a page comment, joining the sentence it broke, and puts back a word a line wrap split', () => {
    const md = [
      '### Reed Lamp',
      '',
      '*Wondrous item, common*',
      '',
      'This lamp burns marsh gas. Any crea-',
      'ture within 10 feet of it sees in a pale',
      '',
      '<!-- Book p. 3 -->',
      '',
      'green light. It is light enough for a creature to carry in one hand.',
    ].join('\n');
    expect(items(md)[0].item.description).toBe(
      'This lamp burns marsh gas. Any creature within 10 feet of it sees in a pale green light. It is light enough for a creature to carry in one hand.',
    );
  });

  it('reads text after the rarity on the type line as the first paragraph', () => {
    const md = [
      '### Reed Lamp',
      '',
      'Wondrous item, rare (requires attunement) This lamp is set with a common pebble.',
      '',
      'It never goes out.',
      '',
      '### Reed Blade',
      '',
      'Weapon (any sword), uncommon (+1), rare (+2), or very rare (+3) (requires attunement) You gain a bonus to attack rolls.',
      '',
      '### Reed Charm',
      '',
      '*Wondrous item (charm), rarity varies (requires attunement)* Each charm casts *light* at will.',
    ].join('\n');
    const by = Object.fromEntries(items(md).map((r) => [r.name, r.item]));
    // "common" in the text is no second rarity.
    expect(by['Reed Lamp']).toMatchObject({
      subtype: 'Wondrous item', rarity: 'rare', requiresAttunement: true,
      description: 'This lamp is set with a common pebble.\n\nIt never goes out.',
    });
    expect(by['Reed Blade']).toMatchObject({
      subtype: 'Weapon (any sword), uncommon (+1), rare (+2), or very rare (+3)', rarity: 'varies', requiresAttunement: true,
      description: 'You gain a bonus to attack rolls.',
    });
    expect(by['Reed Charm']).toMatchObject({ subtype: 'Wondrous item (charm), rarity varies', rarity: 'varies', description: 'Each charm casts *light* at will.' });
  });

  it('ends an entry at a heading of its level with no text below it, a heading printed twice', () => {
    const md = [
      '### Reed Lamp',
      'Wondrous item, common',
      'It glows.',
      '',
      '### Reed Lamp',
      '',
      '<!-- Book p. 4 -->',
      '',
      '### Bog Bead',
      'Potion, uncommon',
      'Tastes of peat.',
      '',
      '### Bog Bead',
    ].join('\n');
    expect(readItemMarkdown(md)).toEqual([
      expect.objectContaining({ name: 'Reed Lamp', warnings: [], item: expect.objectContaining({ description: 'It glows.' }) }),
      expect.objectContaining({ name: 'Bog Bead', warnings: [], item: expect.objectContaining({ description: 'Tastes of peat.' }) }),
    ]);
  });
});

// Added for Mistwarden on 2026-12-18.
describe('fields read from an entry\'s text, and what the dry run says', () => {
  const entry = (name: string, type: string, ...text: string[]) => [`### ${name}`, '', `*${type}*`, '', ...text, ''].join('\n');

  it('reads a magic weapon\'s damage and versatile die from a stat line in its text, and says so', () => {
    const [blade] = readItemMarkdown(entry('Reed Blade', 'Weapon (reed sword), uncommon', 'Reed sword: 1d8 slashing, versatile (1d10).', '', 'It bends but never breaks.'));
    expect(blade).toMatchObject({
      status: 'item',
      item: { kind: 'weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'], damageDice: '1d8', damageType: 'slashing', hands: 'versatile' },
      warnings: ['Damage read from its text: "1d8 slashing"', 'Property read from its text: "Versatile (1d10)"'],
    });
  });

  it('takes no damage from an effect ("takes 1d6 slashing damage", "an extra 1d6"), nor one of several, and says so', () => {
    const rows = readItemMarkdown([
      entry('Thorn Whip', 'Weapon (any whip), rare', 'A creature it hits takes 1d6 slashing damage at the start of its turn.'),
      entry('Twin Reed', 'Weapon (any sword), rare', 'As a reed spear it deals 1d6 piercing; as a reed sword, 1d8 slashing.'),
    ].join('\n'));
    expect(rows.map((r) => r.status === 'item' && [r.item.damage, r.warnings])).toEqual([
      [undefined, ['No damage field: its text names none as a stat line ("1d8 slashing")']],
      [undefined, ['No damage field: its text names several ("1d6 piercing", "1d8 slashing"), none taken']],
    ]);
  });

  it('reads an armor\'s Armor Class from its text where it names one, and says one it cannot read', () => {
    const rows = readItemMarkdown([
      entry('Bark Coat', 'Armor (bark), uncommon', 'This coat of bark has AC 14 + Dex modifier (max 2) and weighs little.'),
      entry('Shell Coat', 'Armor (shell), rare', 'Worn light it gives AC 12 + Dex modifier; worn heavy, AC 16.'),
      entry('Moss Coat', 'Armor (any light), rare', 'You have a +1 bonus to AC while wearing it.'),
    ].join('\n'));
    expect(rows.map((r) => r.status === 'item' && [r.item.armorClass, r.warnings])).toEqual([
      ['14 + Dex modifier (max 2)', ['Armor Class read from its text: "14 + Dex modifier (max 2)"']],
      [undefined, ['No Armor Class field: its text names several ("12 + Dex modifier", "16"), none taken']],
      [undefined, ['No Armor Class field: its text names none ("AC 14 + Dex modifier")']],
    ]);
  });

  it('says a text that stops mid-sentence or is empty, and what only looks wrong, changing none of it', () => {
    const rows = readItemMarkdown([
      entry('Reed Lamp', 'Wondrous item, common', 'It gives you ad vantage on checks in the dark, an advantage few lamps', ''),
      '### Bog Bead',
      '',
      '*Potion, common*',
      '',
      '### Moss Charm',
      '',
      '*Wondrous item, common*',
      '',
      'It hums ]* softly.',
    ].join('\n'));
    expect(rows.map((r) => r.status === 'item' && [r.name, r.item.description, r.warnings])).toEqual([
      ['Reed Lamp', 'It gives you ad vantage on checks in the dark, an advantage few lamps', [
        'Text ends mid-sentence ("…ecks in the dark, an advantage few lamps"): check the book, nothing was added',
        'Possible words split by a space, not changed: "ad vantage"',
      ]],
      ['Bog Bead', '', ['No text']],
      ['Moss Charm', 'It hums ]* softly.', ['Stray characters, not changed: "]*"']],
    ]);
  });

  it('drops a paragraph printed twice and a page comment over two lines, and joins a word split at a line end', () => {
    const twice = 'The lamp burns for an hour on a single wick.';
    const [lamp] = readItemMarkdown(entry('Reed Lamp', 'Wondrous item, common', twice, '', 'Its light is glim-', 'mering. <!-- Book', 'p. 7 -->', '', twice));
    expect(lamp).toMatchObject({
      item: { description: `${twice}\n\nIts light is glimmering.` },
      warnings: [expect.stringMatching(/^Dropped a paragraph printed twice: "The lamp burns/)],
    });
  });
});

it('reads an injury poison as what it does on a weapon, and says so', () => {
  const [row] = readItemMarkdown('## Night Resin\n\nPotion, uncommon\n\nThis injury poison is thick. The creature makes a DC 14 Constitution saving throw, taking 7 (2d6) poison damage on a failed save, or half as much damage on a successful one.\n');
  expect(row).toMatchObject({ status: 'item', item: { effects: [{ name: 'Night Resin', trigger: { on: 'hit', save: { dc: 14, half: true }, coats: { pieces: 1 } } }] } });
  expect((row as { warnings?: string[] }).warnings).toContain('Read as a poison for a weapon: check its DC, damage and condition under Effects');
});
