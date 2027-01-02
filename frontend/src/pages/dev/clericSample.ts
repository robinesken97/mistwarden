// Added for Mistwarden on 2027-01-02.
/**
 * A third-level half-elf cleric for the builder's dev pages (/dev/builder?c=cleric, /dev/builder-draft): names and rules from the
 * SRD 5.1 (CC BY 4.0, GAME_CONTENT_NOTICES.md). ?domain=Name&given=Spell,Spell puts another domain in the Life Domain's place.
 */
import srdClasses from '@/test/srdClasses.json';
import { emptyBuilderState, type BuilderState } from '@/utils/characterBuilder';
import type { ClassDetail, ClassListRow } from '@/types/classes';
import type { SpeciesRow } from '@/types/characterOptions';
import type { SpellSummary } from '@/types/spells';
import type { MappingRow } from '@/utils/rules/effects';
import { SRD_LIST } from './printSpellTexts';

const q = new URLSearchParams(window.location.search);
export const DOMAIN = q.get('domain') ?? 'Life Domain';
export const GIVEN = (q.get('given') ?? 'Bless,Cure Wounds,Lesser Restoration,Spiritual Weapon').split(',');

const TOUCH = 'Touch';
const ACTION = '1 action';
/** name, level, school, casting time, range, duration, ritual. */
const MORE: Array<[string, number, string, string, string, string, boolean?]> = [
  ['Mending', 0, 'Transmutation', '1 minute', TOUCH, 'Instantaneous'],
  ['Resistance', 0, 'Abjuration', ACTION, TOUCH, 'Concentration, up to 1 minute'],
  ['Bane', 1, 'Enchantment', ACTION, '30 feet', 'Concentration, up to 1 minute'],
  ['Command', 1, 'Enchantment', ACTION, '60 feet', '1 round'],
  ['Create or Destroy Water', 1, 'Transmutation', ACTION, '30 feet', 'Instantaneous'],
  ['Detect Evil and Good', 1, 'Divination', ACTION, 'Self', 'Concentration, up to 10 minutes'],
  ['Detect Poison and Disease', 1, 'Divination', ACTION, 'Self', 'Concentration, up to 10 minutes', true],
  ['Inflict Wounds', 1, 'Necromancy', ACTION, TOUCH, 'Instantaneous'],
  ['Protection from Evil and Good', 1, 'Abjuration', ACTION, TOUCH, 'Concentration, up to 10 minutes'],
  ['Purify Food and Drink', 1, 'Transmutation', ACTION, '10 feet', 'Instantaneous', true],
  ['Augury', 2, 'Divination', '1 minute', 'Self', 'Instantaneous', true],
  ['Blindness/Deafness', 2, 'Necromancy', ACTION, '30 feet', '1 minute'],
  ['Calm Emotions', 2, 'Enchantment', ACTION, '60 feet', 'Concentration, up to 1 minute'],
  ['Continual Flame', 2, 'Evocation', ACTION, TOUCH, 'Until dispelled'],
  ['Enhance Ability', 2, 'Transmutation', ACTION, TOUCH, 'Concentration, up to 1 hour'],
  ['Find Traps', 2, 'Divination', ACTION, '120 feet', 'Instantaneous'],
  ['Gentle Repose', 2, 'Necromancy', ACTION, TOUCH, '10 days', true],
  ['Locate Object', 2, 'Divination', ACTION, 'Self', 'Concentration, up to 10 minutes'],
  ['Protection from Poison', 2, 'Abjuration', ACTION, TOUCH, '1 hour'],
  ['Warding Bond', 2, 'Abjuration', ACTION, TOUCH, '1 hour'],
  ['Zone of Truth', 2, 'Enchantment', ACTION, '60 feet', '10 minutes'],
];
// What a domain may give beside the cleric's own list.
const FAERIE_FIRE = `Each object in a 20-foot cube within range is outlined in blue, green, or violet light (your choice). Any creature in the area when the spell is cast is also outlined in light if it fails a Dexterity saving throw. For the duration, objects and affected creatures shed dim light in a 10-foot radius.

Any attack roll against an affected creature or object has advantage if the attacker can see it, and the affected creature or object can't benefit from being invisible.`;
const OTHERS: typeof MORE = [
  ['Burning Hands', 1, 'Evocation', ACTION, 'Self (15-foot cone)', 'Instantaneous'],
  ['Faerie Fire', 1, 'Evocation', ACTION, '60 feet', 'Concentration, up to 1 minute'],
  ['Flaming Sphere', 2, 'Conjuration', ACTION, '60 feet', 'Concentration, up to 1 minute'],
];
const spell = (classes: string[]) => ([name, level, school, castingTime, range, duration, ritual = false]: (typeof MORE)[number]) => ({
  id: name.toLowerCase().replace(/\W+/g, '-'), name, level, school, castingTime, range, duration, ritual, classes, components: 'V, S', concentration: duration.startsWith('Concentration'),
  source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, area: null, element: 'none', description: name === 'Faerie Fire' ? FAERIE_FIRE : 'The text stands in the library.',
  ...(name === 'Inflict Wounds' ? { damage: '3d10 necrotic', attackType: 'melee' } : name === 'Burning Hands' ? { damage: '3d6 fire', saveAbility: 'dexterity' } : name === 'Flaming Sphere' ? { damage: '2d6 fire', saveAbility: 'dexterity' } : {}),
}) as unknown as SpellSummary & { description: string };

const DAMAGE: Record<string, Partial<SpellSummary>> = {
  'Sacred Flame': { damage: '1d8 radiant' }, 'Guiding Bolt': { damage: '4d6 radiant' }, 'Spiritual Weapon': { damage: '1d8+mod force' }, 'Scorching Ray': { damage: '2d6 fire' },
  'Cure Wounds': { healing: '1d8+mod' }, 'Healing Word': { healing: '1d4+mod' }, 'Prayer of Healing': { healing: '2d8+mod' },
};
export const CLERIC_SPELLS = [
  ...SRD_LIST.map((s) => ({ ...s, ...DAMAGE[s.name], ...(s.name === 'Silence' && { ritual: true }) })), ...MORE.map(spell(['Cleric'])), ...OTHERS.map(spell(['Druid', 'Sorcerer'])),
].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

const HALF_ELF_TEXTS = {
  Darkvision: 'Thanks to your elf blood, you have superior vision in dark and dim conditions. You can see in dim light within 60 feet of you as if it were bright light, and in darkness as if it were dim light. You can’t discern color in darkness, only shades of gray.',
  'Fey Ancestry': 'You have advantage on saving throws against being charmed, and magic can’t put you to sleep.',
  'Skill Versatility': 'You gain proficiency in two skills of your choice.',
};
export const halfElf = (row: SpeciesRow): SpeciesRow => ({
  ...row, featureTexts: HALF_ELF_TEXTS,
  description: 'Your half-elf character has some qualities in common with elves and some that are unique to half-elves. Half-elves mature at the same rate humans do and reach adulthood around the age of 20. They live much longer than humans, however, often exceeding 180 years.\n\nHalf-elves share the chaotic bent of their elven heritage. They value both personal freedom and creative expression, demonstrating neither love of leaders nor desire for followers.\n\nHalf-elves are about the same size as humans, ranging from 5 to 6 feet tall. Your size is Medium.',
  data: { ...row.data, darkvision: 60, abilityChoices: 2, skillChoices: 2, languages: ['Common', 'Elvish'], languageChoices: 1, traits: Object.keys(HALF_ELF_TEXTS) },
});

const SRD_CLERIC = (srdClasses as unknown as Array<{ name: string; progression: ClassListRow['progression']; subclasses: Array<{ progression: { features: Array<{ level: number; name: string }> } }> }>).find((c) => c.name === 'Cleric')!;
export const cleric = (row: ClassListRow): ClassListRow => ({ ...row, progression: { ...SRD_CLERIC.progression, preparedSpells: { level: 'full' } } as ClassListRow['progression'] });
export const clericDetail = (row: ClassListRow) => ({
  ...row, description: '', featureTexts: {},
  subclasses: [{ id: 'sc-domain', name: DOMAIN, className: 'Cleric', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', description: '', featureTexts: {}, progression: { features: [{ level: 1, name: 'Domain Spells' }, { level: 2, name: 'Channel Divinity' }] } }],
}) as unknown as ClassDetail;

const levelOf = (name: string) => CLERIC_SPELLS.find((s) => s.name === name)?.level ?? 1;
export const CLERIC_MAPPINGS = [{
  kind: 'subclass', owner: DOMAIN, name: 'domain spells',
  mapping: { alwaysSpells: [1, 2].map((l) => ({ level: l * 2 - 1, spells: GIVEN.filter((n) => Math.max(1, levelOf(n)) === l) })) },
}] as unknown as MappingRow[];

const picked = (...names: string[]): BuilderState['spells'] => names.map((name) => {
  const s = CLERIC_SPELLS.find((x) => x.name === name)!;
  return { name, level: s.level, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id };
});
/** What a newcomer has after the first steps, and the first spells pressed. */
export const CLERIC_STATE: BuilderState = {
  ...emptyBuilderState(),
  species: { name: 'Half-Elf', id: 's-half-elf' }, speciesChoices: ['wisdom', 'constitution'],
  cls: { name: 'Cleric', id: 'cl-cleric', level: 3, subclass: DOMAIN, hitDie: 8 },
  background: { name: 'Acolyte', id: 'b-acolyte' },
  base: { strength: 12, dexterity: 14, constitution: 13, intelligence: 10, wisdom: 15, charisma: 8 },
  classSkills: ['Medicine', 'Persuasion'], speciesSkills: ['Perception', 'Stealth'], languages: ['Celestial', 'Dwarvish', 'Draconic'],
  spells: q.has('none') ? [] : picked('Sacred Flame', 'Guiding Bolt', 'Healing Word'),
};
