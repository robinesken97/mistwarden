// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * SRD 5.1 features that let a character choose from a list (choices.ts), and
 * the options that do something the engine reads, as data. Merged into
 * SRD_FEATURES by srdFeatures.ts. SRD names only; each key is listed with its
 * SRD section in backend/src/__tests__/helpers/openContentNames.ts.
 *
 * An option's mapping is keyed `class:*:<option>`: had by being listed (a pick
 * writes its entry), never by having the class. Options with nothing the
 * engine reads (Protection, most invocations' texts, Metamagic) have no key:
 * the pick is stored and the entry written. Metamagic's effect on a cast is
 * castingOptions.ts's, read off the picks.
 */

import type { ChoiceOption, FeatureChoice } from './choices';
import type { Effect, Modifier } from './model';
import type { FeatureMapping } from './srdFeatures';

const named = (...names: string[]): ChoiceOption[] => names.map((name) => ({ name }));
const effect = (name: string, ...modifiers: Modifier[]): Effect[] => [{ name, source: { kind: 'feature', name }, modifiers }];
/** "You can cast <spell> ... at will, without expending a spell slot." Declared (model.ts `spell`); not evaluated yet. */
const atWill = (name: string, spell: string): FeatureMapping => ({ effects: effect(name, { kind: 'spell', spell, noSlot: true, class: 'Warlock' }) });
/** "You can cast <spell> once using a warlock spell slot. You can't do so again until you finish a long rest." */
const oncePerLongRest: FeatureMapping = { uses: { max: 1, recharge: 'long' } };

// Fighting Style (Fighter 1st, Paladin 2nd, Ranger 2nd; Champion 10th: "a second option from the Fighting Style class feature").
// "You can't take a Fighting Style option more than once, even if you later get to choose again": one group.
const FIGHTER_STYLES = named('Archery', 'Defense', 'Dueling', 'Great Weapon Fighting', 'Protection', 'Two-Weapon Fighting');
const PALADIN_STYLES = named('Defense', 'Dueling', 'Great Weapon Fighting', 'Protection');
const RANGER_STYLES = named('Archery', 'Defense', 'Dueling', 'Two-Weapon Fighting');
const style = (options: ChoiceOption[]): FeatureChoice => ({ name: 'Fighting Style', count: 1, options, group: 'fighting style', prefix: 'Fighting Style: ' });

// Eldritch Invocation List (Warlock). "A level prerequisite refers to your level in this class."
const INVOCATIONS: ChoiceOption[] = [
  { name: 'Agonizing Blast', prereq: { spell: 'Eldritch Blast' } },
  { name: 'Armor of Shadows' },
  { name: 'Ascendant Step', prereq: { level: 9 } },
  { name: 'Beast Speech' },
  { name: 'Beguiling Influence' },
  { name: 'Bewitching Whispers', prereq: { level: 7 } },
  { name: 'Book of Ancient Secrets', prereq: { option: 'Pact of the Tome' } },
  { name: 'Chains of Carceri', prereq: { level: 15, option: 'Pact of the Chain' } },
  { name: "Devil's Sight" },
  { name: 'Dreadful Word', prereq: { level: 7 } },
  { name: 'Eldritch Sight' },
  { name: 'Eldritch Spear', prereq: { spell: 'Eldritch Blast' } },
  { name: 'Eyes of the Rune Keeper' },
  { name: 'Fiendish Vigor' },
  { name: 'Gaze of Two Minds' },
  { name: 'Lifedrinker', prereq: { level: 12, option: 'Pact of the Blade' } },
  { name: 'Mask of Many Faces' },
  { name: 'Master of Myriad Forms', prereq: { level: 15 } },
  { name: 'Minions of Chaos', prereq: { level: 9 } },
  { name: 'Mire the Mind', prereq: { level: 5 } },
  { name: 'Misty Visions' },
  { name: 'One with Shadows', prereq: { level: 5 } },
  { name: 'Otherworldly Leap', prereq: { level: 9 } },
  { name: 'Repelling Blast', prereq: { spell: 'Eldritch Blast' } },
  { name: 'Sculptor of Flesh', prereq: { level: 7 } },
  { name: 'Sign of Ill Omen', prereq: { level: 5 } },
  { name: 'Thief of Five Fates' },
  { name: 'Thirsting Blade', prereq: { level: 5, option: 'Pact of the Blade' } },
  { name: 'Visions of Distant Realms', prereq: { level: 15 } },
  { name: 'Voice of the Chain Master', prereq: { option: 'Pact of the Chain' } },
  { name: 'Whispers of the Grave', prereq: { level: 9 } },
  { name: 'Witch Sight', prereq: { level: 15 } },
];

// The Warlock table's Invocations Known column: 2 at 2nd, 3 at 5th, 4 at 7th, 5 at 9th, 6 at 12th, 7 at 15th, 8 at 18th.
const INVOCATIONS_KNOWN = { class: 'warlock', steps: [{ level: 2, value: 2 }, { level: 5, value: 3 }, { level: 7, value: 4 }, { level: 9, value: 5 }, { level: 12, value: 6 }, { level: 15, value: 7 }, { level: 18, value: 8 }] };

// The Draconic Ancestry table (Dragonborn) and the Draconic Bloodline's (Dragon Ancestor): the same ten dragons.
// The damage type each gives is read from the name (res.ts ancestryDamageType).
const DRAGONS = named('Black', 'Blue', 'Brass', 'Bronze', 'Copper', 'Gold', 'Green', 'Red', 'Silver', 'White');

export const SRD_CHOICE_FEATURES: Record<string, FeatureMapping> = {
  // ── The choices ──
  'class:fighter:fighting style': { choice: style(FIGHTER_STYLES) },
  'class:paladin:fighting style': { level: 2, choice: style(PALADIN_STYLES) },
  'class:ranger:fighting style': { level: 2, choice: style(RANGER_STYLES) },
  'subclass:champion:additional fighting style': { level: 10, choice: { ...style(FIGHTER_STYLES), name: 'Additional Fighting Style' } },
  // Eldritch Invocations, 2nd level: count by Invocations Known; "when you gain a level in this class, you can choose one of the invocations you know and replace it".
  'class:warlock:eldritch invocations': { level: 2, choice: { name: 'Eldritch Invocations', count: INVOCATIONS_KNOWN, options: INVOCATIONS, swap: 'classLevel' } },
  // Pact Boon, 3rd level: one of three.
  'class:warlock:pact boon': { level: 3, choice: { name: 'Pact Boon', count: 1, options: named('Pact of the Chain', 'Pact of the Blade', 'Pact of the Tome') } },
  // Metamagic, 3rd level: two options, another at 10th and 17th. What each does to a cast: castingOptions.ts, read off the picks.
  'class:sorcerer:metamagic': {
    level: 3,
    choice: {
      name: 'Metamagic', write: 'suffix',
      count: { class: 'sorcerer', steps: [{ level: 3, value: 2 }, { level: 10, value: 3 }, { level: 17, value: 4 }] },
      options: named('Careful Spell', 'Distant Spell', 'Empowered Spell', 'Extended Spell', 'Heightened Spell', 'Quickened Spell', 'Subtle Spell', 'Twinned Spell'),
    },
  },
  // Favored Enemy, 1st level, one more at 6th and 14th: a creature type, or two races of humanoid (the text names them).
  'class:ranger:favored enemy': {
    choice: {
      name: 'Favored Enemy', write: 'suffix',
      count: { class: 'ranger', steps: [{ level: 1, value: 1 }, { level: 6, value: 2 }, { level: 14, value: 3 }] },
      options: [
        ...named('Aberrations', 'Beasts', 'Celestials', 'Constructs', 'Dragons', 'Elementals', 'Fey', 'Fiends', 'Giants', 'Monstrosities', 'Oozes', 'Plants', 'Undead'),
        { name: 'Humanoids', detail: 'required' },
      ],
    },
  },
  // Natural Explorer, 1st level, one more at 6th and 10th: a favored terrain.
  'class:ranger:natural explorer': {
    choice: {
      name: 'Natural Explorer', write: 'suffix',
      count: { class: 'ranger', steps: [{ level: 1, value: 1 }, { level: 6, value: 2 }, { level: 10, value: 3 }] },
      options: named('Arctic', 'Coast', 'Desert', 'Forest', 'Grassland', 'Mountain', 'Swamp'),
    },
  },
  // Draconic Ancestry (Dragonborn): one dragon; the breath weapon and the resistance follow it (res.ts dragonbornResistance).
  'species:dragonborn:draconic ancestry': { choice: { name: 'Draconic Ancestry', count: 1, options: DRAGONS, write: 'suffix' } },
  // Dragon Ancestor (Draconic Bloodline, 1st level): one dragon, whose damage type Elemental Affinity reads (spellMods.ts draconicAncestryType).
  'subclass:draconic bloodline:dragon ancestor': { level: 1, choice: { name: 'Dragon Ancestor', count: 1, options: DRAGONS, write: 'suffix' } },

  // ── Options with something the engine reads ──
  // Agonizing Blast: "When you cast eldritch blast, add your Charisma modifier to the damage it deals on a hit."
  'class:*:agonizing blast': { effects: effect('Agonizing Blast', { kind: 'spellMod', mod: { do: 'damage', amount: { ability: 'cha' }, spell: 'eldritch blast' } }) },
  'class:*:armor of shadows': atWill('Armor of Shadows', 'Mage Armor'),
  'class:*:ascendant step': atWill('Ascendant Step', 'Levitate'),
  'class:*:beast speech': atWill('Beast Speech', 'Speak with Animals'),
  // Beguiling Influence: "You gain proficiency in the Deception and Persuasion skills."
  'class:*:beguiling influence': {
    effects: effect('Beguiling Influence', { kind: 'proficiency', what: 'skill', key: 'deception', level: 'proficient' }, { kind: 'proficiency', what: 'skill', key: 'persuasion', level: 'proficient' }),
  },
  'class:*:bewitching whispers': oncePerLongRest,
  'class:*:chains of carceri': atWill('Chains of Carceri', 'Hold Monster'),
  // Devil's Sight: "You can see normally in darkness, both magical and nonmagical, to a distance of 120 feet."
  // shortcut: as darkvision 120 feet for the map's sight; darkness counts as no worse than dim light there. Its own sense once the map tells magical darkness apart.
  "class:*:devil's sight": { effects: effect("Devil's Sight", { kind: 'sense', sense: 'darkvision', feet: 120 }) },
  'class:*:dreadful word': oncePerLongRest,
  'class:*:eldritch sight': atWill('Eldritch Sight', 'Detect Magic'),
  'class:*:fiendish vigor': atWill('Fiendish Vigor', 'False Life'),
  // Lifedrinker: "extra necrotic damage equal to your Charisma modifier (minimum 1)" with the pact weapon: offered on a damage roll.
  // shortcut: the minimum of 1 is not held (a modifier of 0 or less adds nothing), and the roll menu cannot tell the pact weapon apart.
  'class:*:lifedrinker': { rider: { bonus: { ability: 'cha' }, type: 'necrotic' } },
  'class:*:mask of many faces': atWill('Mask of Many Faces', 'Disguise Self'),
  'class:*:master of myriad forms': atWill('Master of Myriad Forms', 'Alter Self'),
  'class:*:minions of chaos': oncePerLongRest,
  'class:*:mire the mind': oncePerLongRest,
  'class:*:misty visions': atWill('Misty Visions', 'Silent Image'),
  'class:*:otherworldly leap': atWill('Otherworldly Leap', 'Jump'),
  'class:*:sculptor of flesh': oncePerLongRest,
  'class:*:sign of ill omen': oncePerLongRest,
  'class:*:thief of five fates': oncePerLongRest,
  // Thirsting Blade: "You can attack with your pact weapon twice, instead of once, whenever you take the Attack action on your turn."
  // shortcut: two attacks with any weapon, as the attack count cannot name the pact weapon.
  'class:*:thirsting blade': { effects: effect('Thirsting Blade', { kind: 'attackCount', count: 2 }) },
  'class:*:visions of distant realms': atWill('Visions of Distant Realms', 'Arcane Eye'),
  'class:*:whispers of the grave': atWill('Whispers of the Grave', 'Speak with Dead'),
  // Pact of the Chain: "You learn the find familiar spell and can cast it as a ritual" (a ritual takes no slot). Declared, as atWill's.
  'class:*:pact of the chain': { effects: effect('Pact of the Chain', { kind: 'spell', spell: 'Find Familiar', noSlot: true, class: 'Warlock' }) },
  // Pact of the Tome: "choose three cantrips from any class's spell list": the level-up's spell step reads `learn`.
  'class:*:pact of the tome': { learn: { pick: { count: 3, level: 0 } } },
};
