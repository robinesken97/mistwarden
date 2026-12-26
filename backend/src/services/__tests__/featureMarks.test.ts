// Added for Mistwarden on 2026-12-25.
/** What a book's text marks as rules (services/featureMarks.ts), read and stored. Every feature and item is invented. */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { importClasses } from '../classImport';
import { readFeatureMarks, readNaturalOne } from '../featureMarks';
import { readItemMarkdown } from '../itemMarkdown';
import { importOptionMarkdown } from '../optionImport';
import { importItemMarkdown } from '../itemImport';

const read = (text: string, className?: string) => readFeatureMarks('Lantern Lore', text, className);
const run = randomUUID().slice(0, 8);

describe('a marked paragraph', () => {
  it.each([
    ['**Always prepared:** Bless, Aid; 5th level: Haste', { alwaysSpells: [{ level: 1, spells: ['Bless', 'Aid'] }, { level: 5, spells: ['Haste'] }] }],
    ['**Added to the spell list:** Light; Level 5: Fly, Fear', { listSpells: ['Light', { level: 5, spells: ['Fly', 'Fear'] }] }],
    ['**Uses**: your proficiency bonus per long rest.', { uses: { max: { proficiency: true }, recharge: 'long' } }],
    ['**Uses:** 2 per short or long rest', { uses: { max: 2, recharge: 'short' } }],
    ['**Die:** add d6 to your checks and saving throws; 5th level: d8', { die: { do: 'add', on: ['check', 'save'], whose: 'own', die: { class: 'wickwright', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }] } } }],
    ['**Die:** take d4 off another creature\'s attacks', { die: { do: 'reduce', on: ['attack'], whose: 'other', die: 4 } }],
    ['**Choose:** 2; 6th level: 3 of Keen Wick, Warm Plate, Steady Flame\n\n**In items at once:** 1; 6th level: 2', { choice: {
      name: 'Lantern Lore', count: { class: 'wickwright', steps: [{ level: 1, value: 2 }, { level: 6, value: 3 }] }, options: [{ name: 'Keen Wick' }, { name: 'Warm Plate' }, { name: 'Steady Flame' }],
      imbue: { active: { class: 'wickwright', steps: [{ level: 1, value: 1 }, { level: 6, value: 2 }] } },
    } }],
    ['**In an item:** armor or shield, +1, attunement, resistance to cold', { imbue: { into: ['armor', 'shield'], bonus: 1, attunement: true, effects: [{ name: 'Lantern Lore', source: { kind: 'item', name: 'Lantern Lore' }, modifiers: [{ kind: 'resist', damage: ['cold'], level: 'resistance' }] }] } }],
    ['**Heals:** 2d6 + Wisdom modifier, one creature, 30 feet, bonus action\n\n**Once per creature:** until it finishes a long rest', { effects: [{ name: 'Lantern Lore', source: { kind: 'feature', name: 'Lantern Lore' }, modifiers: [
      { kind: 'heal', dice: { count: 2, sides: 6 }, amount: { ability: 'wis' }, to: 'one', action: 'bonus', feet: 30, oncePerTarget: 'long' }] }] }],
  ])('%s', (text, mapping) => { expect(read(`The lamp is lit.\n\n${text}\n\nIt goes out.`, 'wickwright')).toEqual({ mapping, warnings: [] }); });

  it.each([['a short rest', 'short'], ['it finishes a short or long rest', 'short'], ['it finishes a short or a long rest', 'short'], ['its next long rest', 'long']])('once per creature until %s: %s', (until, rest) => {
    expect(read(`**Heals:** 5, one creature\n\n**Once per creature:** until ${until}`)).toMatchObject({ mapping: { effects: [{ modifiers: [{ oncePerTarget: rest }] }] }, warnings: [] });
  });

  it('says so where the rest does not read', () => {
    const { mapping, warnings } = read('**Heals:** 5, one creature\n\n**Once per creature:** until dusk or a long rest');
    expect(mapping.effects?.[0].modifiers[0]).not.toHaveProperty('oncePerTarget');
    expect(warnings).toEqual(['"Lantern Lore": "Once per creature" does not read: kept as text only']);
  });

  it.each([
    '**Always prepared:** 25th level: Bless', '**Added to the spell list:** ;', '**Uses:** a few per long rest', '**Uses:** 3 per blue moon', '**Uses:** 0x per rest', '**Die:** add d7 to your checks', '**Die:** add d6 to your luck',
    '**Choose:** some of Keen Wick', '**Choose:** 2 of Keen Wick, Keen Wick', '**In an item:** boots of speed', '**In an item:** weapon', '**Heals:** everybody', '**Heals:** 2d7', '**Once per creature:** until a long rest', '**In items at once:** 2',
  ])('that does not read stays text and is named: %s', (text) => {
    const { mapping, warnings } = read(text);
    expect(mapping).toEqual({});
    expect(warnings).toEqual([expect.stringMatching(/^"Lantern Lore": ".+" .+: kept as text only$/)]);
  });

  it('leaves other bold words, and a mark in the middle of a sentence, alone', () => {
    expect(read('**Hit Points:** 5\n\nIts **uses:** are many. **Unknown thing:** 3\n\n****:** x\n\n**Uses:**')).toEqual({ mapping: {}, warnings: [expect.stringContaining('"Uses" does not read')] });
  });
});

describe('a weapon\'s drawback on a natural 1', () => {
  const trigger = (text: string) => readNaturalOne('Cinder Blade', text)?.[0].trigger;
  it('is damage to its holder where the words say so, else said as it stands', () => {
    expect(trigger('Hot.\n\n**On a natural 1:** 1d4 fire damage.')).toEqual({ on: 'natural1', action: { damage: { count: 1, sides: 4 }, type: 'fire' } });
    expect(trigger('**On a natural 1:** its wielder takes 2d6 cold damage')).toMatchObject({ action: { damage: { count: 2, sides: 6 }, type: 'cold' } });
    expect(trigger('**On a natural 1:** the blade goes dark until dawn')).toEqual({ on: 'natural1', action: { prompt: 'the blade goes dark until dawn' } });
    expect(trigger('**On a natural 1:** 1d7 odd damage')).toEqual({ on: 'natural1', action: { prompt: '1d7 odd damage' } });
    expect(readNaturalOne('Cinder Blade', 'On a natural 1 it burns.')).toBeNull();
  });

  it('is on the imported weapon, its paragraph still in the text', () => {
    const [row] = readItemMarkdown('## CINDER BLADE\n*Weapon (longsword), rare*\n\nIt smoulders.\n\n**On a natural 1:** 1d4 fire damage.\n');
    expect(row).toMatchObject({ status: 'item', item: { effects: [{ trigger: { on: 'natural1' } }], description: expect.stringContaining('**On a natural 1:**') } });
  });
});

describe('the import', () => {
  const source = { sourceTag: `marks-${run}`, edition: '2014' };
  const names = { className: `Wickwright ${run}`, feat: `Lamp Friend ${run}`, blade: `Cinder Blade ${run}` };
  const levels = Array.from({ length: 20 }, () => ({ features: [] as string[] }));
  levels[1] = { features: ['Kindled Craft'] };
  const cls = (text: string) => ({ classes: [{ name: names.className, progression: { hitDie: 8, subclassLevel: 3, levels }, featureTexts: { 'Kindled Craft': text } }] });
  const key = { kind_owner_name: { kind: 'class', owner: names.className.toLowerCase(), name: 'kindled craft' } };
  const stored = async () => (await prisma.featureMapping.findUnique({ where: key }))?.mapping;
  const rowsOf = (out: { body: unknown }) => (out.body as { rows: Array<{ status: string; warnings: string[] }> }).rows;

  afterAll(async () => {
    const tagged = { where: { source: `custom:${source.sourceTag}` } };
    await prisma.featureMapping.deleteMany({ where: { owner: { endsWith: run } } });
    await Promise.all([prisma.classTemplate.deleteMany(tagged), prisma.featTemplate.deleteMany(tagged), prisma.itemTemplate.deleteMany(tagged)]);
    await prisma.librarySource.deleteMany({ where: { tag: `custom:${source.sourceTag}` } });
  });

  it('says in a dry run what it reads and writes nothing, then writes the feature\'s mapping', async () => {
    const text = 'You kindle things.\n\n**Uses:** PB per long rest\n\n**Die:** add much';
    const dry = await importClasses({ ...source, dryRun: true, ...cls(text) });
    expect(rowsOf(dry)[0].warnings).toEqual(['"Kindled Craft": "Die" does not read: kept as text only', '"Kindled Craft": read as rules: uses']);
    expect(await stored()).toBeUndefined();
    await importClasses({ ...source, ...cls(text) });
    expect(await stored()).toEqual({ uses: { max: { proficiency: true }, recharge: 'long' } });
    expect((await prisma.classTemplate.findFirstOrThrow({ where: { name: names.className } })).featureTexts).toEqual({ 'Kindled Craft': text });
  });

  it('never writes over a block that is there, and adds one that is missing', async () => {
    await prisma.featureMapping.update({ where: key, data: { mapping: { uses: { max: 5, recharge: 'long' } } } });
    const out = await importClasses({ ...source, replaceExisting: true, ...cls('**Uses:** PB per long rest\n\n**Added to the spell list:** Light') });
    expect(rowsOf(out)[0].warnings).toEqual(['"Kindled Craft": its mapping keeps its own uses', '"Kindled Craft": read as rules: spells on the list']);
    expect(await stored()).toEqual({ uses: { max: 5, recharge: 'long' }, listSpells: ['Light'] });
  });

  it('leaves a feature the SRD table knows to the table', async () => {
    const levelsOf = levels.map((l, i) => (i === 0 ? { features: ['Bardic Inspiration'] } : l));
    const out = await importClasses({ ...source, dryRun: true, classes: [{ name: 'Bard', progression: { hitDie: 8, subclassLevel: 3, levels: levelsOf }, featureTexts: { 'Bardic Inspiration': '**Uses:** 9 per long rest' } }] });
    expect(rowsOf(out)[0].warnings).toEqual(['"Bardic Inspiration": the app has rules for this feature already: kept as text only']);
  });

  it('reads a feat\'s Markdown and a weapon\'s', async () => {
    await importOptionMarkdown('feat', { ...source, markdown: `## Feats\n\n### ${names.feat}\n\nYou know lamps.\n\n**Uses:** PB per long rest\n`, onlyUnderHeading: 'Feats' });
    expect((await prisma.featureMapping.findFirst({ where: { kind: 'feat', name: names.feat.toLowerCase() } }))?.mapping).toEqual({ uses: { max: { proficiency: true }, recharge: 'long' } });
    await importItemMarkdown({ ...source, markdown: `## ${names.blade}\n*Weapon (longsword), rare*\n\n**On a natural 1:** 1d4 fire damage.\n` });
    expect((await prisma.itemTemplate.findFirstOrThrow({ where: { name: names.blade } })).effects).toMatchObject([{ trigger: { on: 'natural1' } }]);
  });
});
