// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * SRD 5.1 features that let a character choose from a list (choices.ts), and
 * the options that do something the engine reads, as data. Merged into
 * SRD_FEATURES by srdFeatures.ts. SRD names only; each key is listed with its
 * SRD section in backend/src/__tests__/helpers/openContentNames.ts.
 *
 * An option's mapping is keyed `class:*:<option>`: had by being listed (a pick
 * writes its entry), never by having the class. Options with nothing the
 * engine reads (most invocations' texts, Metamagic) have no key:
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
const oncePerLongRest = (name: string, spell: string): FeatureMapping => ({
  uses: { max: 1, recharge: 'long' }, effects: effect(name, { kind: 'spell', spell, noSlot: true, class: 'Warlock', cost: { from: name, amount: 1 }, pactSlot: true }),
});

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

/** The Circle Spells tables (SRD 5.1, Circle of the Land), each land's at druid levels 3, 5, 7 and 9. */
const LAND_SPELLS: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  Arctic: [['Hold Person', 'Spike Growth'], ['Sleet Storm', 'Slow'], ['Freedom of Movement', 'Ice Storm'], ['Commune with Nature', 'Cone of Cold']],
  Coast: [['Mirror Image', 'Misty Step'], ['Water Breathing', 'Water Walk'], ['Control Water', 'Freedom of Movement'], ['Conjure Elemental', 'Scrying']],
  Desert: [['Blur', 'Silence'], ['Create Food and Water', 'Protection from Energy'], ['Blight', 'Hallucinatory Terrain'], ['Insect Plague', 'Wall of Stone']],
  Forest: [['Barkskin', 'Spider Climb'], ['Call Lightning', 'Plant Growth'], ['Divination', 'Freedom of Movement'], ['Commune with Nature', 'Tree Stride']],
  Grassland: [['Invisibility', 'Pass without Trace'], ['Daylight', 'Haste'], ['Divination', 'Freedom of Movement'], ['Dream', 'Insect Plague']],
  Mountain: [['Spider Climb', 'Spike Growth'], ['Lightning Bolt', 'Meld into Stone'], ['Stone Shape', 'Stoneskin'], ['Passwall', 'Wall of Stone']],
  Swamp: [['Acid Arrow', 'Darkness'], ['Water Walk', 'Stinking Cloud'], ['Freedom of Movement', 'Locate Creature'], ['Insect Plague', 'Scrying']],
};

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
    // Advantage on Wisdom (Survival) checks to track them, and on Intelligence checks to recall information about them: whether a check is one, the player says.
    effects: [{ name: 'Favored Enemy', source: { kind: 'feature', name: 'Favored Enemy' }, modifiers: [
      { kind: 'situation', on: { kind: 'check', ability: 'wis', skill: 'survival' }, does: 'adv', text: 'to track a favored enemy' },
      { kind: 'situation', on: { kind: 'check', ability: 'int' }, does: 'adv', text: 'to recall something about a favored enemy' },
    ] }],
  },
  // Natural Explorer, 1st level, one more at 6th and 10th: a favored terrain.
  'class:ranger:natural explorer': {
    choice: {
      name: 'Natural Explorer', write: 'suffix',
      count: { class: 'ranger', steps: [{ level: 1, value: 1 }, { level: 6, value: 2 }, { level: 10, value: 3 }] },
      options: named('Arctic', 'Coast', 'Desert', 'Forest', 'Grassland', 'Mountain', 'Swamp'),
    },
    // The proficiency bonus doubled on an Intelligence or Wisdom check related to it, with a skill the ranger is proficient in.
    effects: [{ name: 'Natural Explorer', source: { kind: 'feature', name: 'Natural Explorer' }, modifiers: (['int', 'wis'] as const).map((ability) => ({ kind: 'situation', on: { kind: 'check', ability }, does: 'double', text: 'related to a favored terrain' })) }],
  },
  // Circle Spells (Circle of the Land), from 3rd level: "Choose that land": its spells are always prepared, by druid level.
  'subclass:circle of the land:circle spells': {
    level: 3,
    choice: { name: 'Circle Spells', count: 1, options: named(...Object.keys(LAND_SPELLS)), write: 'suffix' },
    alwaysSpells: Object.entries(LAND_SPELLS).flatMap(([option, groups]) => groups.map((spells, i) => ({ level: 3 + 2 * i, spells: [...spells], option, spellLevel: 2 + i }))),
  },
  // Draconic Ancestry (Dragonborn): one dragon; the breath weapon and the resistance follow it (res.ts dragonbornResistance).
  'species:dragonborn:draconic ancestry': { choice: { name: 'Draconic Ancestry', count: 1, options: DRAGONS, write: 'suffix' } },
  // Dragon Ancestor (Draconic Bloodline, 1st level): one dragon, whose damage type Elemental Affinity reads (spellMods.ts draconicAncestryType).
  'subclass:draconic bloodline:dragon ancestor': { level: 1, choice: { name: 'Dragon Ancestor', count: 1, options: DRAGONS, write: 'suffix' } },

  // Hunter (Ranger Archetype): one of each list at 3rd, 7th, 11th and 15th level. Listed as "Hunter's Prey: Colossus Slayer"; the options
  // the engine reads are srdFeatures.subclass.ts's, keyed `subclass:hunter:<option>`, the rest are their name on the sheet.
  ...Object.fromEntries(([
    [3, "Hunter's Prey", ['Colossus Slayer', 'Giant Killer', 'Horde Breaker']],
    [7, 'Defensive Tactics', ['Escape the Horde', 'Multiattack Defense', 'Steel Will']],
    [11, 'Multiattack', ['Volley', 'Whirlwind Attack']],
    [15, "Superior Hunter's Defense", ['Evasion', 'Stand Against the Tide', 'Uncanny Dodge']],
  ] as const).map(([level, name, options]) => [`subclass:hunter:${name.toLowerCase()}`, { level, choice: { name, count: 1, options: named(...options), group: name.toLowerCase(), prefix: `${name}: ` } }])),
  // Uncanny Dodge (Superior Hunter's Defense): as the rogue's.
  'subclass:hunter:uncanny dodge': {
    effects: [{ name: 'Uncanny Dodge', source: { kind: 'feature', name: 'Uncanny Dodge' }, modifiers: [{ kind: 'reaction', reaction: { on: 'hit', do: 'halve', sees: true } }] }],
  },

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
  'class:*:bewitching whispers': oncePerLongRest('Bewitching Whispers', 'Compulsion'),
  'class:*:chains of carceri': atWill('Chains of Carceri', 'Hold Monster'),
  // Devil's Sight: "You can see normally in darkness, both magical and nonmagical, to a distance of 120 feet."
  // shortcut: as darkvision 120 feet for the map's sight; darkness counts as no worse than dim light there. A check reads `normalInDark`.
  "class:*:devil's sight": { effects: effect("Devil's Sight", { kind: 'sense', sense: 'darkvision', feet: 120, normalInDark: true }) },
  'class:*:dreadful word': oncePerLongRest('Dreadful Word', 'Confusion'),
  'class:*:eldritch sight': atWill('Eldritch Sight', 'Detect Magic'),
  'class:*:fiendish vigor': atWill('Fiendish Vigor', 'False Life'),
  // Lifedrinker: "extra necrotic damage equal to your Charisma modifier (minimum 1)" with the pact weapon: offered on its damage roll, on every weapon's while none is marked.
  'class:*:lifedrinker': { rider: { bonus: { ability: 'cha', min: 1 }, type: 'necrotic', onWeapon: 'pactWeapon' } },
  'class:*:mask of many faces': atWill('Mask of Many Faces', 'Disguise Self'),
  'class:*:master of myriad forms': atWill('Master of Myriad Forms', 'Alter Self'),
  'class:*:minions of chaos': oncePerLongRest('Minions of Chaos', 'Conjure Elemental'),
  'class:*:mire the mind': oncePerLongRest('Mire the Mind', 'Slow'),
  'class:*:misty visions': atWill('Misty Visions', 'Silent Image'),
  'class:*:otherworldly leap': atWill('Otherworldly Leap', 'Jump'),
  'class:*:sculptor of flesh': oncePerLongRest('Sculptor of Flesh', 'Polymorph'),
  'class:*:sign of ill omen': oncePerLongRest('Sign of Ill Omen', 'Bestow Curse'),
  'class:*:thief of five fates': oncePerLongRest('Thief of Five Fates', 'Bane'),
  // Thirsting Blade: "You can attack with your pact weapon twice, instead of once, whenever you take the Attack action on your turn."
  // With any weapon while none is marked as the pact weapon.
  'class:*:thirsting blade': { effects: effect('Thirsting Blade', { kind: 'attackCount', count: 2, onWeapon: 'pactWeapon' }) },
  'class:*:visions of distant realms': atWill('Visions of Distant Realms', 'Arcane Eye'),
  'class:*:whispers of the grave': atWill('Whispers of the Grave', 'Speak with Dead'),
  // Pact of the Blade: the marked weapon "counts as magical for the purpose of overcoming resistance and immunity to nonmagical attacks and damage", and its warlock is proficient with it (attacks.ts).
  'class:*:pact of the blade': { effects: effect('Pact of the Blade', { kind: 'magicStrikes', onWeapon: 'pactWeapon' }) },
  // Pact of the Chain: "You learn the find familiar spell and can cast it as a ritual" (a ritual takes no slot). Declared, as atWill's.
  'class:*:pact of the chain': { effects: effect('Pact of the Chain', { kind: 'spell', spell: 'Find Familiar', noSlot: true, class: 'Warlock' }) },
  // Pact of the Tome: "choose three cantrips from any class's spell list": the level-up's spell step reads `learn`.
  'class:*:pact of the tome': { learn: { pick: { count: 3, level: 0 } } },
};
