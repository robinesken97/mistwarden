// Added for Mistwarden on 2026-12-25.
// ============================================
// The character builder with the approved sketch's content, for overlays,
// ui-check and pictures: a dev-only route (/dev/builder, App.tsx, never in a
// production build). The server is played from memory, nothing is saved.
//   ?step=0..7  the step to open (default 0), with everything before it chosen
//   ?empty      nothing chosen
//   ?c=chooser  the question before the builder
//   ?draft      a draft on this device: the chooser's two ways, and the question on closing
//   ?draft=sent the same, sent off without an answer: the chooser says so
//   ?manual     the scores are typed
//   ?c=error    the options do not load
//   ?c=books    an elf from two books that differ, a third that only adds subspecies, and a half-elf from three;
//               (also the Acolyte, the School of Evocation and a feat from two); &shown=players leaves the book to the players, &shown=custom:chv is an administrator's pick, &shown=each every row by itself (before)
//   ?c=grants   a rogue dwarf: choices that features give, on the skills step
//   ?c=cleric   a third-level half-elf cleric with the SRD's spells (clericSample.ts), as /dev/builder-draft has it
//   ?cls=X&lv=N a human of that class; a Cleric has the Life Domain's spells; ?cls=Bard&lv=10 has Magical Secrets on the spells step
// The page marks <html data-ready> once nothing loads any more.
// Names are invented.
// ============================================

import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import api from '@/services/api';
import { CHOICE_FEATURES } from './choiceClasses';
import { CLERIC_MAPPINGS, CLERIC_SPELLS, CLERIC_STATE, cleric, clericDetail, halfElf } from './clericSample';
import CharacterBuilder from '@/components/character/builder/CharacterBuilder';
import NewCharacterChooser from '@/components/character/builder/NewCharacterChooser';
import { emptyBuilderState, type BuilderState } from '@/utils/characterBuilder';
import { onePerName } from '@/utils/onePerName';
import type { Ability } from '@/utils/levelUp';
import type { Campaign } from '@/types';
import type { SpellSummary } from '@/types/spells';
import type { ClassListRow } from '@/types/classes';
import type { BackgroundData, CharacterOptionRow, CharacterOptions, FeatData, SpeciesData } from '@/types/characterOptions';

const q = new URLSearchParams(window.location.search);
const GRANTS = q.get('c') === 'grants';

const row = <T,>(id: string, name: string, data: T, description = '', featureTexts: Record<string, string> = {}): CharacterOptionRow<T> => ({
  id, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, data, description, featureTexts,
});
const species = (name: string, bonus: Partial<Record<Ability, number>>, speed: number, more: Partial<SpeciesData> = {}, description = '', texts: Record<string, string> = {}) =>
  row<SpeciesData>(`s-${name.toLowerCase()}`, name, {
    size: 'Medium', speed, abilityBonuses: Object.entries(bonus).map(([ability, value]) => ({ ability: ability as Ability, value })), skills: [], languages: ['Common'], proficiencies: [], traits: [], subspecies: [], ...more,
  }, description, texts);
const sub = (name: string, bonus: Partial<Record<Ability, number>> = {}) => ({ name, abilityBonuses: Object.entries(bonus).map(([ability, value]) => ({ ability: ability as Ability, value })), skills: [], languages: [], proficiencies: [], traits: [] });

const ELF_TEXTS = {
  Darkvision: 'Accustomed to twilit forests and the night sky, you have superior vision in dark and dim conditions.',
  'Keen Senses': 'You have proficiency in the Perception skill.',
  'Fey Ancestry': 'You have advantage on saving throws against being charmed, and magic can’t put you to sleep.',
  Trance: 'Elves don’t need to sleep.',
  'Elf Weapon Training': 'You have proficiency with the longsword, shortsword, shortbow and longbow.',
  Cantrip: 'You know one cantrip of your choice from the wizard spell list.',
  'Extra Language': 'You can speak, read and write one extra language of your choice.',
};
// As long as a book's own: a quoted passage, heads and a table of dice, for the details' "From the book".
const HALF_ELF_TEXT = [
  '> *The pilot kept two names, one for the quay and one for the reeds. Ask for the wrong one and she would not turn her head, but she brought every boat home.*',
  'Half-elves stand between two worlds and are at home in neither. They have the curiosity and the drive of their human parent and the senses and the love of nature of the elven one.',
  '### Diplomats or Wanderers',
  'Many of them settle where people of every kind meet, in harbours and market towns. Others take to the road early, and find company among those who do not ask where somebody belongs.',
  '### Half-Elf Names',
  'They take the names of either people. One who grew up among humans often carries an elven name, and one raised by elves a human one.',
  '- Names from the quay: Brannoc, Ilse, Tamsin and Wendel, short enough to be called over the water.',
  '- Names from the reeds: Aelirra, Faelar and Sylvenna, which the harbour folk shorten at once.',
  'A young half-elf ages as a human does and reaches adulthood at twenty, but lives for much longer, often past a hundred and eighty years. Those who stay in one place outlive their first friends, and many leave before that.',
].join('\n\n');
const HALF_ELF_TEXTS = {
  Darkvision: 'Thanks to your elf blood, you have superior vision in dark and dim conditions.',
  'Fey Ancestry': 'You have advantage on saving throws against being charmed, and magic can’t put you to sleep.',
  'Skill Versatility': 'You gain proficiency in two skills of your choice.',
};
const CLERIC_TEXT = [
  'A cleric is a go-between for the living and the powers they pray to. Where the temple bell falls silent, a cleric carries the rite out into the world, with a mace in one hand and a healing word on the tongue.',
  '### Creating a Cleric',
  'Which power do you serve, and what does it ask of you? Settle that first: your domain follows from it, and so does much of what you can do.',
  '### Hit Points',
  'You start with 8 + your Constitution modifier. For every level after the first you gain 1d8 (or 5) + your Constitution modifier, and you regain hit points with your d8 Hit Dice on a short rest.',
  '### Proficiencies',
  '**Armor:** Light armor, medium armor, shields\n**Weapons:** Simple weapons\n**Tools:** None\n**Saving Throws:** Wisdom, Charisma',
  '### Equipment',
  'You start with a mace (1d6 bludgeoning damage), scale mail, a light crossbow (1d8 piercing damage) with 20 bolts, a shield and a holy symbol.',
].join('\n\n');
const ACOLYTE_TEXT = [
  'You served in a temple and know its rites. You are no cleric by that alone: serving at an altar is not the same as channeling divine power.',
  '### Suggested Characteristics',
  'Acolytes are shaped by what they saw in their temples, and by the people who came there for help.',
  '| d8 | Personality Trait |\n|---|---|\n| 1 | I see omens in every event and action. |\n| 2 | Nothing can shake my optimistic attitude. |\n| 3 | I quote, or misquote, sacred texts in almost every situation. |\n| 4 | I am tolerant of other faiths and respect what others hold holy. |',
  '| d6 | Ideal |\n|---|---|\n| 1 | **Tradition.** The old rites have to be kept. |\n| 2 | **Charity.** I always try to help those in need. |',
].join('\n\n');
const ALL: Record<Ability, number> = { strength: 1, dexterity: 1, constitution: 1, intelligence: 1, wisdom: 1, charisma: 1 };
const bg = (name: string, data: Partial<BackgroundData>, description = '', texts: Record<string, string> = {}) =>
  row<BackgroundData>(`b-${name.toLowerCase().replace(/ /g, '-')}`, name, { skills: [], tools: [], languages: [], equipment: [], ...data }, description, texts);

const OPTIONS: CharacterOptions = {
  species: [
    species('Dragonborn', { strength: 2, charisma: 1 }, 30),
    species('Dwarf', { constitution: 2 }, 25, { traits: GRANTS ? ['Tool Proficiency'] : [], subspecies: [sub('Hill Dwarf', { wisdom: 1 })] }),
    species('Elf', { dexterity: 2 }, 30, {
      darkvision: 60, languages: ['Common', 'Elvish'], skills: ['Perception'], traits: Object.keys(ELF_TEXTS).slice(0, 4),
      subspecies: [{ ...sub('High Elf', { intelligence: 1 }), traits: Object.keys(ELF_TEXTS).slice(4), languageChoices: 1, proficiencies: ['Longsword', 'Shortsword', 'Shortbow', 'Longbow'] }],
    }, 'Graceful, long-lived people with keen senses who rest in a trance instead of sleeping.', ELF_TEXTS),
    species('Gnome', { intelligence: 2 }, 25, { subspecies: [sub('Rock Gnome', { constitution: 1 })] }),
    species('Half-Elf', { charisma: 2 }, 30, { abilityChoices: 2, darkvision: 60, languages: ['Common', 'Elvish'], languageChoices: 1, traits: Object.keys(HALF_ELF_TEXTS),
      subspecies: [sub('Harbour Half-Elf', { wisdom: 1 }), sub('Reed Half-Elf')] }, HALF_ELF_TEXT, HALF_ELF_TEXTS),
    species('Half-Orc', { strength: 2, constitution: 1 }, 30),
    species('Halfling', { dexterity: 2 }, 25, { subspecies: [sub('Lightfoot', { charisma: 1 })] }),
    species('Human', ALL, 30),
    species('Tiefling', { intelligence: 1, charisma: 2 }, 30),
  ],
  backgrounds: [
    bg('Acolyte', { skills: ['Insight', 'Religion'], languageChoices: 2, gold: 15, feature: 'Shelter of the Faithful', equipment: ['Holy symbol', 'Prayer book', '5 sticks of incense', 'Vestments', 'Common clothes'] },
      ACOLYTE_TEXT, { 'Shelter of the Faithful': 'As an acolyte, you command the respect of those who share your faith.' }),
    bg('Glass Diver', { skills: ['Athletics'], skillChoices: { count: 1 }, feature: 'Deep Breath' }),
    bg('Harbour Clerk', { skills: ['History', 'Insight'], feature: 'Ledger Access' }),
  ],
  feats: [],
};

const DICE: Record<string, number> = { Barbarian: 12, Bard: 8, Cleric: 8, Druid: 8, Fighter: 10, Monk: 8, Paladin: 10, Ranger: 10, Rogue: 8, Sorcerer: 6, Warlock: 8, Wizard: 6 };
const CASTERS: Record<string, Ability> = { Bard: 'charisma', Cleric: 'wisdom', Druid: 'wisdom', Sorcerer: 'charisma', Warlock: 'charisma', Wizard: 'intelligence' };
const WIZARD_TEXTS: Record<string, string> = {
  Spellcasting: 'As a student of arcane magic, you have a spellbook containing spells that show the first glimmerings of your true power.',
  'Arcane Recovery': 'You have learned to regain some of your magical energy by studying your spellbook.',
  'Evocation Savant': 'The gold and time you must spend to copy an evocation spell into your spellbook is halved.',
  'Sculpt Spells': 'You can create pockets of relative safety within the effects of your evocation spells.',
  'Ability Score Improvement': 'You can increase one ability score of your choice by 2, or two ability scores of your choice by 1.',
};
const levels = (at: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: at[i + 1] ?? [] }));
const BARD_KNOWN = [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22];
const BARD = levels({ 1: ['Spellcasting', 'Bardic Inspiration'], 4: ['Ability Score Improvement'], 10: ['Magical Secrets'] }).map((l, i) => ({ ...l, cantripsKnown: i < 3 ? 2 : i < 9 ? 3 : 4, spellsKnown: BARD_KNOWN[i] }));
// The class's own skills (SRD 5.1); an empty list is any skill.
const skills = (count: number, ...from: string[]) => ({ count, from });
const CLASS_SKILLS: Record<string, { count: number; from: string[] }> = {
  Barbarian: skills(2, 'Animal Handling', 'Athletics', 'Intimidation', 'Nature', 'Perception', 'Survival'),
  Bard: skills(3),
  Cleric: skills(2, 'History', 'Insight', 'Medicine', 'Persuasion', 'Religion'),
  Druid: skills(2, 'Arcana', 'Animal Handling', 'Insight', 'Medicine', 'Nature', 'Perception', 'Religion', 'Survival'),
  Fighter: skills(2, 'Acrobatics', 'Animal Handling', 'Athletics', 'History', 'Insight', 'Intimidation', 'Perception', 'Survival'),
  Monk: skills(2, 'Acrobatics', 'Athletics', 'History', 'Insight', 'Religion', 'Stealth'),
  Paladin: skills(2, 'Athletics', 'Insight', 'Intimidation', 'Medicine', 'Persuasion', 'Religion'),
  Ranger: skills(3, 'Animal Handling', 'Athletics', 'Insight', 'Investigation', 'Nature', 'Perception', 'Stealth', 'Survival'),
  Rogue: skills(4, 'Acrobatics', 'Athletics', 'Deception', 'Insight', 'Intimidation', 'Investigation', 'Perception', 'Performance', 'Persuasion', 'Sleight of Hand', 'Stealth'),
  Sorcerer: skills(2, 'Arcana', 'Deception', 'Insight', 'Intimidation', 'Persuasion', 'Religion'),
  Warlock: skills(2, 'Arcana', 'Deception', 'History', 'Intimidation', 'Investigation', 'Nature', 'Religion'),
};
// A paladin's gear, for the weapon picks of the equipment step.
const PALADIN_GEAR = [['A martial weapon and a shield', 'Two martial weapons'], ['Five javelins', 'Any simple melee weapon'], ['Priest’s pack', 'Explorer’s pack'], ['Chain mail'], ['Holy symbol']];
const WEAPONS = ['Club', 'Crossbow, heavy', 'Longsword', 'Mace', 'Warhammer'].map((name) => ({ id: `w-${name}`, name, kind: 'weapon', source: 'srd', rarity: null, requiresAttunement: false, properties: [], damage: null }));
const CLASSES: ClassListRow[] = Object.entries(DICE).map(([name, hitDie]) => ({
  id: `cl-${name.toLowerCase()}`, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z',
  progression: name === 'Wizard'
    ? {
      hitDie, savingThrows: ['intelligence', 'wisdom'], casterKind: 'full', spellcastingAbility: 'intelligence', preparedSpells: { level: 'full' }, subclassTitle: 'Arcane Tradition', subclassLevel: 2,
      levels: levels({ 1: ['Spellcasting', 'Arcane Recovery'], 2: ['Arcane Tradition'], 4: ['Ability Score Improvement'] }).map((l, i) => ({ ...l, cantripsKnown: i < 3 ? 3 : 4 })),
      skillChoices: { count: 2, from: ['Arcana', 'History', 'Insight', 'Investigation', 'Medicine', 'Religion'] },
      proficiencies: { weapons: 'Daggers, darts, slings, quarterstaffs and light crossbows' },
      startingEquipment: [['Quarterstaff', 'Dagger'], ['Component pouch', 'Arcane focus'], ['Scholar’s pack', 'Explorer’s pack'], ['Spellbook']],
    }
    : { hitDie, savingThrows: ['strength', 'constitution'], casterKind: CASTERS[name] ? 'full' : 'none', spellcastingAbility: CASTERS[name], subclassLevel: name === 'Cleric' ? 1 : 3, skillChoices: CLASS_SKILLS[name], levels: name === 'Bard' && name === q.get('cls') ? BARD : levels(GRANTS && name === 'Rogue' ? { 1: ['Expertise'] } : name === q.get('cls') ? CHOICE_FEATURES[name] ?? {} : {}), ...(name === 'Paladin' ? { startingEquipment: PALADIN_GEAR } : {}) },
}));
const EVOCATION = {
  id: 'sc-evocation', name: 'School of Evocation', className: 'Wizard', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', description: '',
  progression: { features: [{ level: 2, name: 'Evocation Savant' }, { level: 2, name: 'Sculpt Spells' }] },
};
// ?cls=Bard&lv=6: a College of Lore bard, for its Additional Magical Secrets.
const LIFE = { ...EVOCATION, id: 'sc-life', name: 'Life Domain', className: 'Cleric', progression: { features: [{ level: 1, name: 'Domain Spells' }, { level: 1, name: 'Disciple of Life' }] } };
const LORE = {
  id: 'sc-lore', name: 'College of Lore', className: 'Bard', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', description: '',
  progression: { features: [{ level: 6, name: 'Additional Magical Secrets' }] },
};

const spell = (name: string, level: number, school: string, range: string, more: Partial<SpellSummary> = {}) =>
  ({ id: name.toLowerCase().replace(/ /g, '-'), name, level, school, range, classes: ['Wizard'], source: 'srd', campaignId: null, ritual: false, concentration: false, ...more }) as SpellSummary;
const SPELLS = [
  spell('Fire Bolt', 0, 'Evocation', '120 ft.'), spell('Mage Hand', 0, 'Conjuration', '30 ft.'), spell('Prestidigitation', 0, 'Transmutation', '10 ft.'), spell('Light', 0, 'Evocation', 'Touch'),
  spell('Magic Missile', 1, 'Evocation', '120 ft.'), spell('Shield', 1, 'Abjuration', 'Self'), spell('Mage Armor', 1, 'Abjuration', 'Touch'), spell('Detect Magic', 1, 'Divination', 'Self', { ritual: true }),
  spell('Sleep', 1, 'Enchantment', '90 ft.'), spell('Find Familiar', 1, 'Conjuration', '10 ft.', { ritual: true }),
  spell('Scorching Ray', 2, 'Evocation', '120 ft.'), spell('Invisibility', 2, 'Illusion', 'Touch'),
];
// Other classes' spells, for a bard's Magical Secrets.
const OTHERS = q.get('cls') === 'Bard' ? [
  spell('Spiritual Weapon', 2, 'Evocation', '60 ft.', { classes: ['Cleric'] }), spell('Counterspell', 3, 'Abjuration', '60 ft.', { classes: ['Wizard'] }),
  spell('Aura of Life', 4, 'Abjuration', 'Self', { classes: ['Paladin'] }), spell('Swift Quiver', 5, 'Transmutation', 'Touch', { classes: ['Ranger'] }),
] : [];

const CHOSEN: BuilderState = {
  ...emptyBuilderState(),
  species: { name: 'Elf', id: 's-elf', subspecies: 'High Elf' },
  cls: { name: 'Wizard', id: 'cl-wizard', level: 4, subclass: 'School of Evocation', hitDie: 6 },
  background: { name: 'Acolyte', id: 'b-acolyte' },
  base: { strength: 8, dexterity: 14, constitution: 13, intelligence: 15, wisdom: 12, charisma: 10 },
  abilityExtras: [{ ability: 'wisdom', value: 1, source: 'Blessing of the Tide' }],
  improvements: { 4: { mode: 'one', abilities: ['intelligence'], feat: null } },
  classSkills: ['Arcana', 'Investigation'],
  languages: ['Draconic', 'Celestial'],
  items: [{ name: 'Potion of Healing', quantity: 2 }, { name: 'Rope, hempen', quantity: 1 }],
  spells: SPELLS.map((s) => ({ name: s.name, level: s.level, ritual: s.ritual, librarySpellId: s.id })),
  alignment: 'Neutral Good',
  personality: { traits: 'I quote old texts at the wrong moment.', ideals: 'Knowledge is owed to whoever asks.', bonds: 'The archive that took me in.', flaws: 'I trust a written word more than a spoken one.' },
  backstory: 'Raised among the drowned stacks of the harbour archive, Elowen left when the tide ledgers began to rewrite themselves.',
  appearance: { age: '112', height: '5 ft 6', weight: '118 lb', eyes: 'Grey', skin: 'Pale', hair: 'Silver' },
};

// ?c=books: invented books, as the server answers them (utils/onePerName.ts).
const ELF = OPTIONS.species.find((s) => s.name === 'Elf')!;
const HALF_ELF = OPTIONS.species.find((s) => s.name === 'Half-Elf')!;
const SHOWN = q.get('shown');
const BOOK_ELVES = [
  { ...ELF, id: 'elf-lrp', source: 'custom:lrp', data: { ...ELF.data, traits: [...ELF.data.traits, 'Lantern Sight'] }, featureTexts: { ...ELF_TEXTS, 'Lantern Sight': 'You see the colour of a flame you lit yourself from a mile away.' } },
  { ...ELF, id: 'elf-chv', source: 'custom:chv', data: { ...ELF.data, speed: 35 } },
  { ...HALF_ELF, id: 'half-elf-lrp', source: 'custom:lrp', data: { ...HALF_ELF.data, traits: ['Lantern Sight'] } },
  { ...HALF_ELF, id: 'half-elf-chv', source: 'custom:chv', data: { ...HALF_ELF.data, size: undefined, speed: undefined, abilityBonuses: [], abilityChoices: undefined, traits: [], subspecies: [sub('Harbour Half-Elf', { wisdom: 1 }), sub('Reed Half-Elf')] } },
  { ...ELF, id: 'elf-bam', source: 'custom:bam', featureTexts: { 'Marsh Step': 'Mud and shallow water do not slow you.' }, data: { ...ELF.data, size: undefined, speed: undefined, abilityBonuses: [], traits: [], skills: [], languages: [], darkvision: undefined, subspecies: [{ ...sub('Marsh Elf', { wisdom: 1 }), traits: ['Marsh Step'] }, { ...sub('Hollow Elf', { charisma: 1 }) }] } },
];
const shownRows = <T extends { id: string; name: string; source: string; campaignId: string | null }>(rows: T[]) => {
  const marked = rows.map((s) => (SHOWN === 'players' ? { ...s, playersChoose: true } : s.source === SHOWN ? { ...s, pinned: true } : s));
  return SHOWN === 'each' ? marked : onePerName(marked);
};
const ACOLYTE = OPTIONS.backgrounds.find((b) => b.name === 'Acolyte')!;
const WARDED = row<FeatData>('warded-lrp', 'Lantern Warded', {}, 'You keep a light no wind puts out, and it warns you of what comes near.');
const BOOK_OPTIONS: CharacterOptions = {
  species: shownRows([...OPTIONS.species, ...BOOK_ELVES]),
  backgrounds: shownRows([...OPTIONS.backgrounds, { ...ACOLYTE, id: 'acolyte-lrp', source: 'custom:lrp' }, { ...ACOLYTE, id: 'acolyte-chv', source: 'custom:chv', data: { ...ACOLYTE.data, skills: ['History', 'Religion'] } }]),
  feats: shownRows([{ ...WARDED, source: 'custom:lrp' }, { ...WARDED, id: 'warded-chv', source: 'custom:chv', data: { prerequisite: 'Wisdom 13 or higher' }, description: 'Once a day, a lantern you hold turns a creature away.' }]),
};
const BOOK_EVOCATION = shownRows([EVOCATION, { ...EVOCATION, id: 'evocation-lrp', source: 'custom:lrp' }, { ...EVOCATION, id: 'evocation-chv', source: 'custom:chv', progression: { features: [{ level: 2, name: 'Evocation Savant' }, { level: 2, name: 'Harbour Flame' }] } }]);
if (q.get('c') === 'books') Object.assign(CHOSEN, { species: { name: 'Elf', id: SHOWN === 'custom:chv' ? 'elf-chv' : 'elf-lrp', subspecies: 'Marsh Elf' }, background: { name: 'Acolyte', id: 'acolyte-lrp' }, improvements: { 4: { mode: 'feat', abilities: [], feat: { id: 'warded-lrp', name: 'Lantern Warded', source: 'custom:lrp' } } } });

// ?c=grants: a rogue dwarf, so that the skills step has choices that features give.
if (GRANTS) Object.assign(CHOSEN, { species: { name: 'Dwarf', id: 's-dwarf', subspecies: 'Hill Dwarf' }, cls: { name: 'Rogue', id: 'cl-rogue', level: 1, hitDie: 8 }, classSkills: ['Stealth', 'Deception'], improvements: {}, languages: [], grantPicks: {} });
// ?cls=Fighter&lv=1: a human of that class, for the choices its features bring.
const asked = q.get('cls');
if (asked) Object.assign(CHOSEN, { species: { name: 'Human', id: 's-human' }, cls: { name: asked, id: `cl-${asked.toLowerCase()}`, level: Number(q.get('lv') ?? 1), hitDie: DICE[asked], ...(asked === 'Bard' && Number(q.get('lv')) >= 6 ? { subclass: LORE.name } : asked === 'Cleric' ? { subclass: LIFE.name } : {}) }, classSkills: [], improvements: {}, languages: [], spells: [] });
// ?c=cleric: the sample of clericSample.ts.
const SAMPLE = q.get('c') === 'cleric';
if (SAMPLE) {
  OPTIONS.species = OPTIONS.species.map((s) => (s.name === 'Half-Elf' ? halfElf(s) : s));
  CLASSES.splice(CLASSES.findIndex((c) => c.name === 'Cleric'), 1, cleric(CLASSES.find((c) => c.name === 'Cleric')!));
  Object.assign(CHOSEN, CLERIC_STATE);
}
// Another caster has the wizard's spells for a list.
const LIBRARY: SpellSummary[] = SAMPLE ? CLERIC_SPELLS : [...SPELLS.map((s) => (asked ? { ...s, classes: [...(s.classes ?? []), asked] } : s)), ...OTHERS];
// ?sp=Half-Elf: that species, with a text as long as a book's.
if (q.get('sp')) CHOSEN.species = { name: q.get('sp')!, id: `s-${q.get('sp')!.toLowerCase()}`, ...(q.get('sub') ? { subspecies: q.get('sub')! } : {}) };
const step = Number(q.get('step') ?? 0);
const INITIAL = q.has('empty') ? { step } : {
  step,
  // The sketch chooses step by step: only what is behind the open step, and its own picks.
  state: {
    ...CHOSEN,
    cls: step >= 1 ? CHOSEN.cls : null,
    background: step >= 2 ? CHOSEN.background : null,
    name: step === 7 ? 'Elowen Vance' : '',
    ...(q.has('manual') ? { method: 'manual' as const } : {}),
  },
};
const CAMPAIGN = { id: 'c1', name: 'Harbour of Glass', gameSystem: 'FIFTH_EDITION' } as unknown as Campaign;

// Dev only: the API answered from memory, so the page needs no server or sign-in.
const fail = async () => { throw new Error('The campaign’s options could not be loaded.'); };
Object.assign(api, {
  listCampaignClasses: q.get('c') === 'error' ? fail : async () => ({ classes: CLASSES, subclasses: [...(q.get('c') === 'books' ? BOOK_EVOCATION : [EVOCATION]), LORE, LIFE] }),
  getCampaignClass: async (_campaignId: string | null, id: string) => {
    const cls = CLASSES.find((c) => c.id === id)!;
    if (SAMPLE && cls.name === 'Cleric') return clericDetail(cls);
    const wizard = cls.name === 'Wizard';
    return { ...cls, description: wizard ? 'A scholar of magic who learns spells from a spellbook and prepares them anew each day.' : cls.name === 'Cleric' ? CLERIC_TEXT : '', subclasses: wizard ? (q.get('c') === 'books' ? BOOK_EVOCATION : [EVOCATION]) : cls.name === 'Bard' ? [LORE] : cls.name === 'Cleric' ? [LIFE] : [], featureTexts: wizard ? WIZARD_TEXTS : {} };
  },
  listCampaignCharacterOptions: q.get('c') === 'error' ? fail : async () => (q.get('c') === 'books' ? BOOK_OPTIONS : OPTIONS),
  listFeatureMappings: async () => (SAMPLE ? CLERIC_MAPPINGS : []),
  getCampaignSources: async () => ({ sources: [['srd', 'SRD 5.1'], ['custom:lrp', 'Lantern Road Primer'], ['custom:chv', 'Chronicle of the Harbour Vale'], ['custom:bam', 'Beasts and Marshes']].map(([tag, name]) => ({ tag, name, edition: '2014' })) }),
  listCampaignSpells: async () => LIBRARY,
  getCampaignSpell: async (_campaignId: string | null, id: string) => ({ description: 'A sample spell.', ...LIBRARY.find((s) => s.id === id)! }),
  listCampaignItems: async () => WEAPONS,
  getAiHelpStatus: async () => ({ serverEnabled: true, allowed: true, limit: 5, used: 0, left: 5 }),
});

const CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const noop = () => {};

export default function Builder() {
  useEffect(() => {
    const timer = setInterval(() => {
      if (CLIENT.isFetching() || !document.querySelector('[role="dialog"]')) return;
      document.documentElement.dataset.ready = 'true';
      clearInterval(timer);
    }, 300);
    return () => clearInterval(timer);
  }, []);
  return (
    <QueryClientProvider client={CLIENT}>
      {q.get('c') === 'chooser'
        ? <NewCharacterChooser campaigns={[CAMPAIGN]} draftOf={q.has('draft') ? () => ({ state: CHOSEN, step: 4, rolls: [], skipped: [], creating: q.get('draft') === 'sent' }) : undefined} onClose={noop} onChoose={noop} />
        : <CharacterBuilder campaign={CAMPAIGN} draft={q.has('draft') ? 'dev-draft' : undefined} initial={INITIAL} onClose={noop} onCreated={noop} />}
    </QueryClientProvider>
  );
}
