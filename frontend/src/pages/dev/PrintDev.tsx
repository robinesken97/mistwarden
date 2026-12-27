// Added for Mistwarden on 2026-12-25.
/** /dev/print/:id (blank-sheet (the sheet to fill in) | blank | small | large | caster | veteran | hoard (40 items, 30 spells) | barbarian-fighter | diviner | <class>-5 | <class>-11 | readme (the Aldric of the README's pictures)): the print page on sample characters, without a server. */

import { XP_BY_LEVEL } from '@/utils/characterBuilder';
import CharacterPrintPage from '@/pages/CharacterPrintPage';
import { Navigate, useParams } from 'react-router';
import { api } from '@/services/api';
import { queryKeys } from '@/hooks/queries';
import { queryClient } from '@/lib/queryClient';
import type { Character } from '@/types';
import { mappedEntry } from '@/utils/rules/effects/resync';
import type { FeatureOrigin } from '@/utils/rules/effects/srdFeatures';
import { sheet } from './sheet/aldric';
import { castSheet } from './themes/readmeScenes';
import spells from './sheet/spells';
import { SRD_LIST, SRD_SPELLS, srdRow } from './printSpellTexts';

const WIZARD = spells.cases!.find((c) => c.id === 'sp-wizard')!.character;

const item = (name: string, more: object = {}) => ({ name, quantity: 1, weight: 1, ...more });
const feature = (name: string, source: string, description: string, level = 1) => ({ name, source, level, description });
const attack = (name: string, attackBonus: number, damageRoll: string, damageType: string, more: object = {}) => ({ name, attackBonus, damageRoll, damageType, range: 5, ...more });
const hitDice = (die: string, max: number, cls: string) => [{ die, maximum: max, remaining: max, class: cls }];

const PALADIN_FEATURES = [
  feature('Darkvision', 'Half-Elf', 'You can see in dim light within 60 feet of you as if it were bright light.'),
  feature('Divine Sense', 'Paladin', 'The presence of strong evil registers on your senses like a noxious odor.'),
  feature('Lay on Hands', 'Paladin', 'You have a pool of healing power that replenishes when you take a long rest.'),
  feature('Divine Smite', 'Paladin', 'When you hit a creature with a melee weapon attack, you can expend one spell slot to deal radiant damage to the target.', 2),
  feature('Sacred Oath', 'Oath of Devotion', 'You swear the oath that binds you as a paladin forever.', 3),
  feature('Extra Attack', 'Paladin', 'You can attack twice, instead of once, whenever you take the Attack action on your turn.', 5),
  feature('Shelter of the Faithful', 'Acolyte', 'You command the respect of those who share your faith.'),
  feature('Grappler', 'Feat', 'You have advantage on attack rolls against a creature you are grappling.'),
  feature('Lucky charm', 'Gift of the river folk', 'Once per day the charm grows warm.'),
];

const LONG = 'Raised by the lantern keepers of the river town, she learned to read the water before she learned to read letters. ';
const PACK = ['Longsword', 'Shield', 'Chain Mail', 'Javelin', 'Potion of Healing', 'Rope, hempen', 'Torch', 'Bedroll', 'Mess kit', 'Tinderbox', 'Rations', 'Waterskin', 'Holy symbol', 'Ring of Jumping', 'Wand of Magic Missiles', 'Grappling hook', 'Crowbar', 'Hammer', 'Piton', 'Lantern, hooded', 'Oil flask', 'Backpack'];

const KINDS: Record<string, string> = { Longsword: 'weapon', Shield: 'shield', 'Chain Mail': 'armor', Javelin: 'weapon', 'Potion of Healing': 'potion', 'Ring of Jumping': 'ring', 'Wand of Magic Missiles': 'wand' };

// What a row copied from the Library carries besides its kind.
const LIBRARY_DATA: Record<string, object> = {
  Longsword: { subtype: 'Martial Melee Weapons' }, Javelin: { subtype: 'Simple Melee Weapons' }, 'Chain Mail': { armor: { kind: 'heavy', base: 16 } },
};

export const CHARACTERS: Record<string, Character> = {
  small: sheet('Bryn', 'Fighter', 1, [16, 14, 14, 10, 12, 8], [0, 2], {
    background: 'Soldier', alignment: 'Neutral good', armorClass: 16, hp: { current: 12, maximum: 12, temporary: 0 },
    hitDice: hitDice('d10', 1, 'Fighter'), skills: { athletics: { proficient: true }, perception: { proficient: true } },
    attacks: [attack('Longsword', 5, '1d8+3', 'slashing'), attack('Handaxe', 5, '1d6+3', 'slashing', { range: 20 })],
    inventory: [item('Longsword', { kind: 'weapon', subtype: 'Martial Melee Weapons', equippable: true, equipped: true, weight: 3 }), item('Shield', { kind: 'shield', equippable: true, equipped: true, weight: 6 }), item('Rope, hempen', { kind: 'gear', weight: 10 })],
    currency: { pp: 0, gp: 10, ep: 0, sp: 0, cp: 0 },
    featuresAndTraits: [feature('Second Wind', 'Fighter', 'You have a limited well of stamina that you can draw on to protect yourself from harm.')],
    proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons', tools: 'Vehicles (land)', languages: 'Common, Dwarvish' },
  }),
  // Nothing on it yet: the sheet one prints to fill in by hand.
  blank: sheet('New Character', 'Fighter', 1, [10, 10, 10, 10, 10, 10], [], {}),
  large: sheet('Aldric', 'Paladin', 5, [18, 10, 14, 9, 12, 16], [4, 5], {
    hp: { current: 38, maximum: 44, temporary: 5 }, armorClass: 18, inspiration: true,
    spellcasting: { class: 'Paladin', ability: 'charisma', slots: { '1': { total: 4, expended: 0 }, '2': { total: 2, expended: 0 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] },
    race: 'Half-Elf', background: 'Acolyte', alignment: 'Lawful good', playerName: 'Sam', experiencePoints: 6500, level: 5, darkvisionFeet: 60,
    hitDice: hitDice('d10', 5, 'Paladin'), deathSaves: { successes: 1, failures: 2 }, conditions: ['Deafened', 'Poisoned', 'Prone'], exhaustionLevel: 1,
    skills: { athletics: { proficient: true }, insight: { proficient: true }, religion: { proficient: true, expertise: true } },
    customSkills: [{ name: 'River lore', ability: 'wisdom', proficient: true }],
    attacks: [attack('Longsword', 7, '1d8+4', 'slashing', { properties: ['versatile'], additionalDamage: [{ damageRoll: '1d8', damageType: 'radiant', label: 'Divine Smite' }] }), attack('Javelin', 7, '1d6+4', 'piercing', { properties: ['thrown 30/120'] }), attack('Dagger', 7, '1d4+4', 'piercing', { properties: ['finesse', 'light', 'thrown 20/60'] }), attack('Dagger (Off-hand)', 7, '1d4', 'piercing', { properties: ['finesse', 'light', 'thrown 20/60', 'bonus action'] }), attack('Fire flask', 5, '1d4', 'fire', { range: 20 })],
    inventory: [...PACK, ...PACK.slice(5, 16)].filter((name) => !['Ring of Jumping', 'Wand of Magic Missiles'].includes(name)).map((name, i) => item(name, { kind: KINDS[name] ?? 'gear', quantity: (i % 4) + 1, equippable: i < 3, equipped: i < 3, notes: i % 7 === 0 ? 'Marked with the sign of the lantern.' : '' })),
    currency: { pp: 2, gp: 145, ep: 0, sp: 8, cp: 4 },
    featuresAndTraits: PALADIN_FEATURES,
    proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons', tools: 'None', languages: 'Common, Elvish, Celestial' },
    appearance: { age: '34', height: '5 ft 10 in', weight: '160 lb', eyes: 'Grey', skin: 'Tan', hair: 'Black' },
    personality: { traits: 'I quote old river sayings in every situation.', ideals: 'Charity. I always try to help those in need.', bonds: 'I owe my life to the priest who took me in.', flaws: 'I judge others harshly, and myself even more.' },
    // About 1500 words: the extreme the backstory's frame and columns must hold.
    backstory: Array.from({ length: 16 }, () => LONG.repeat(5).trim()).join('\n\n'),
    alliesAndOrganizations: { name: 'The Lantern Keepers', description: LONG },
    treasure: 'A silver lantern that never needs oil.',
  }),
  caster: {
    ...WIZARD,
    data: {
      ...(WIZARD.data as object), race: 'High Elf', background: 'Sage', alignment: 'Neutral good',
      hitDice: hitDice('d6', 17, 'Wizard'), skills: { arcana: { proficient: true, expertise: true }, history: { proficient: true } },
      attacks: [attack('Quarterstaff', 5, '1d6', 'bludgeoning')],
      inventory: [item('Quarterstaff', { equippable: true, equipped: true }), item('Spellbook', { weight: 3 }), item('Potion of Healing', { quantity: 2 })],
      featuresAndTraits: [feature('Arcane Recovery', 'Wizard', 'Once per day when you finish a short rest, you can recover spell slots.'), feature('Fey Ancestry', 'High Elf', 'You have advantage on saving throws against being charmed.')],
      proficiencies: { weapons: 'Daggers, darts, slings, quarterstaffs', languages: 'Common, Elvish, Draconic' },
    },
  } as Character,
};

const readme = castSheet('Corvin');
CHARACTERS.readme = { ...readme, id: 'readme', data: {
  ...(readme.data as object), playerName: 'Sam', alignment: 'Lawful good',
  proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons', tools: 'None', languages: 'Common, Elvish' },
} } as Character;

const SECOND_DIE: Record<string, number> = { Fighter: 10, Sorcerer: 6, Wizard: 6 };

/** A feature as the builder stores it: the SRD mapping's uses and dice on the entry. */
function classSample(id: string, name: string, race: string, classes: Array<[string, number]>, features: Array<[string, FeatureOrigin['kind'], string, number?]>, scores: number[], saves: number[], die: number, more: object = {}): Character {
  const level = classes.reduce((sum, [, n]) => sum + n, 0);
  const base = sheet(name, classes.map(([cls]) => cls).join(' / '), level, scores, saves, {
    race, classes: classes.map(([cls, n]) => ({ name: cls, level: n })), background: 'Acolyte', alignment: 'Neutral good', playerName: 'Sam', experiencePoints: XP_BY_LEVEL[level - 1],
    // `die` is the first class's; a second class brings its own.
    armorClass: 16, hp: { current: 0, maximum: level * (die / 2 + 3), temporary: 0 }, hitDice: classes.flatMap(([cls, n], i) => hitDice(`d${i === 0 ? die : SECOND_DIE[cls] ?? CLASSES[cls]?.die ?? 8}`, n, cls)),
    skills: { athletics: { proficient: true }, insight: { proficient: true }, perception: { proficient: true } },
    attacks: [attack('+1 Longsword', 7, '1d8+4', 'slashing', { properties: ['versatile'] }), attack('Javelin', 6, '1d6+3', 'piercing', { properties: ['thrown 30/120'] })],
    proficiencies: { armor: 'Light armor, medium armor', weapons: 'Simple weapons, martial weapons', tools: 'None', languages: 'Common, Dwarvish' }, ...more,
  });
  const entries: unknown[] = [];
  for (const [title, kind, owner, at = 1] of features) {
    const entry = { name: title, source: owner, level: at, description: '' };
    entries.push(mappedEntry(entry, { kind, owner, level: at }, [], base.data, entries));
  }
  return { ...base, id, data: { ...(base.data as object), featuresAndTraits: entries } } as Character;
}

// Names only: what each class has gained at the level, and the SRD's one subclass.
const CLASSES: Record<string, { die: number; scores: number[]; saves: number[]; race: string; species: string[]; cast?: ['full' | 'half' | 'pact', string]; own: Array<[number, string]>; sub: [string, Array<[number, string]>] }> = {
  Barbarian: { die: 12, scores: [18, 14, 16, 8, 12, 10], saves: [0, 2], race: 'Half-Orc', species: ['Relentless Endurance', 'Savage Attacks'], own: [[1, 'Rage'], [1, 'Unarmored Defense'], [2, 'Reckless Attack'], [2, 'Danger Sense'], [5, 'Extra Attack'], [5, 'Fast Movement'], [7, 'Feral Instinct'], [9, 'Brutal Critical']], sub: ['Path of the Berserker', [[3, 'Frenzy'], [6, 'Mindless Rage'], [10, 'Intimidating Presence']]] },
  Bard: { die: 8, scores: [10, 14, 14, 10, 12, 18], saves: [1, 5], race: 'Half-Elf', species: ['Fey Ancestry'], cast: ['full', 'charisma'], own: [[1, 'Spellcasting'], [1, 'Bardic Inspiration'], [2, 'Jack of All Trades'], [2, 'Song of Rest'], [5, 'Font of Inspiration'], [6, 'Countercharm'], [10, 'Magical Secrets']], sub: ['College of Lore', [[3, 'Cutting Words'], [3, 'Bonus Proficiencies']]] },
  Cleric: { die: 8, scores: [14, 10, 14, 10, 18, 12], saves: [4, 5], race: 'Hill Dwarf', species: ['Dwarven Resilience', 'Stonecunning'], cast: ['full', 'wisdom'], own: [[1, 'Spellcasting'], [2, 'Channel Divinity'], [5, 'Destroy Undead'], [10, 'Divine Intervention']], sub: ['Life Domain', [[1, 'Disciple of Life'], [2, 'Channel Divinity: Preserve Life'], [6, 'Blessed Healer'], [8, 'Divine Strike']]] },
  Druid: { die: 8, scores: [10, 14, 14, 12, 18, 10], saves: [3, 4], race: 'Wood Elf', species: ['Fey Ancestry', 'Trance', 'Mask of the Wild'], cast: ['full', 'wisdom'], own: [[1, 'Druidic'], [1, 'Spellcasting'], [2, 'Wild Shape']], sub: ['Circle of the Land', [[2, 'Bonus Cantrip'], [2, 'Natural Recovery'], [6, "Land's Stride"], [10, "Nature's Ward"]]] },
  Fighter: { die: 10, scores: [18, 14, 16, 10, 12, 8], saves: [0, 2], race: 'Human', species: [], own: [[1, 'Fighting Style: Defense'], [1, 'Second Wind'], [2, 'Action Surge'], [5, 'Extra Attack'], [9, 'Indomitable']], sub: ['Champion', [[3, 'Improved Critical'], [7, 'Remarkable Athlete'], [10, 'Additional Fighting Style']]] },
  Monk: { die: 8, scores: [12, 18, 14, 10, 16, 8], saves: [0, 1], race: 'Human', species: [], own: [[1, 'Unarmored Defense'], [1, 'Martial Arts'], [2, 'Ki'], [2, 'Unarmored Movement'], [3, 'Deflect Missiles'], [4, 'Slow Fall'], [5, 'Extra Attack'], [5, 'Stunning Strike'], [6, 'Ki-Empowered Strikes'], [7, 'Evasion'], [7, 'Stillness of Mind'], [10, 'Purity of Body']], sub: ['Way of the Open Hand', [[3, 'Open Hand Technique'], [6, 'Wholeness of Body'], [11, 'Tranquility']]] },
  Paladin: { die: 10, scores: [18, 10, 14, 9, 12, 16], saves: [4, 5], race: 'Half-Elf', species: ['Fey Ancestry'], cast: ['half', 'charisma'], own: [[1, 'Divine Sense'], [1, 'Lay on Hands'], [2, 'Fighting Style: Defense'], [2, 'Spellcasting'], [2, 'Divine Smite'], [3, 'Divine Health'], [5, 'Extra Attack'], [6, 'Aura of Protection'], [10, 'Aura of Courage'], [11, 'Improved Divine Smite']], sub: ['Oath of Devotion', [[3, 'Channel Divinity: Sacred Weapon'], [7, 'Aura of Devotion']]] },
  Ranger: { die: 10, scores: [12, 18, 14, 10, 16, 8], saves: [0, 1], race: 'Wood Elf', species: ['Fey Ancestry', 'Mask of the Wild'], cast: ['half', 'wisdom'], own: [[1, 'Favored Enemy (Undead)'], [1, 'Natural Explorer'], [2, 'Fighting Style: Archery'], [2, 'Spellcasting'], [3, 'Primeval Awareness'], [5, 'Extra Attack'], [8, "Land's Stride"], [10, 'Hide in Plain Sight']], sub: ['Hunter', [[3, 'Colossus Slayer'], [7, 'Steel Will'], [11, 'Volley']]] },
  Rogue: { die: 8, scores: [10, 18, 14, 14, 10, 10], saves: [1, 3], race: 'Lightfoot Halfling', species: ['Lucky', 'Brave', 'Halfling Nimbleness'], own: [[1, 'Expertise'], [1, 'Sneak Attack'], [1, "Thieves' Cant"], [2, 'Cunning Action'], [5, 'Uncanny Dodge'], [7, 'Evasion'], [11, 'Reliable Talent']], sub: ['Thief', [[3, 'Fast Hands'], [3, 'Second-Story Work'], [9, 'Supreme Sneak']]] },
  Sorcerer: { die: 6, scores: [8, 14, 14, 10, 12, 18], saves: [2, 5], race: 'Dragonborn', species: ['Breath Weapon (Red)', 'Damage Resistance'], cast: ['full', 'charisma'], own: [[1, 'Spellcasting'], [2, 'Font of Magic'], [3, 'Metamagic']], sub: ['Draconic Bloodline', [[1, 'Dragon Ancestor'], [1, 'Draconic Resilience'], [6, 'Elemental Affinity']]] },
  Warlock: { die: 8, scores: [8, 14, 14, 10, 12, 18], saves: [4, 5], race: 'Tiefling', species: ['Hellish Resistance', 'Infernal Legacy'], cast: ['pact', 'charisma'], own: [[1, 'Pact Magic'], [2, 'Eldritch Invocations'], [2, 'Agonizing Blast'], [3, 'Pact of the Blade'], [11, 'Mystic Arcanum']], sub: ['The Fiend', [[1, "Dark One's Blessing"], [6, "Dark One's Own Luck"], [10, 'Fiendish Resilience']]] },
  Wizard: { die: 6, scores: [8, 14, 14, 18, 12, 10], saves: [3, 4], race: 'High Elf', species: ['Fey Ancestry', 'Trance'], cast: ['full', 'intelligence'], own: [[1, 'Spellcasting'], [1, 'Arcane Recovery']], sub: ['School of Evocation', [[2, 'Sculpt Spells'], [6, 'Potent Cantrip'], [10, 'Empowered Evocation']]] },
};
const SLOTS = { full: { 5: [4, 3, 2], 11: [4, 3, 3, 3, 2, 1] }, half: { 5: [4, 2], 11: [4, 3, 3] } };
const slots = (totals: number[]) => Object.fromEntries(totals.flatMap((total, i) => (total ? [[String(i + 1), { total, expended: 0 }]] : [])));

for (const [cls, c] of Object.entries(CLASSES)) {
  for (const level of [5, 11] as const) {
    const id = `${cls.toLowerCase()}-${level}`;
    CHARACTERS[id] = classSample(id, `${cls} ${level}`, c.race, [[cls, level]], [
      ...c.own.filter(([at]) => at <= level).map(([at, title]): [string, FeatureOrigin['kind'], string, number] => [title, 'class', cls, at]),
      ...c.sub[1].filter(([at]) => at <= level).map(([at, title]): [string, FeatureOrigin['kind'], string, number] => [title, 'subclass', c.sub[0], at]),
      // A subspecies's traits are its species' ("High Elf": Elf).
      ...c.species.map((title): [string, FeatureOrigin['kind'], string] => [title, 'species', c.race.split(' ').pop()!]),
      ['Shelter of the Faithful', 'background', 'Acolyte'],
    ], c.scores, c.saves, c.die, { classes: [{ name: cls, level, ...(level >= 3 && { subclass: c.sub[0] }) }], ...(c.cast && { spellcasting: { class: cls, ability: c.cast[1], spells: [], ...(c.cast[0] === 'pact' ? { slots: {}, pactSlots: { level: level === 5 ? 3 : 5, total: level === 5 ? 2 : 3, expended: 0 } } : { slots: slots(SLOTS[c.cast[0]][level]) }) } }) });
  }
}

// The extreme case: thirteen classes at once, the thirteenth invented.
const EVERY = [...Object.keys(CLASSES), 'Tinker'].map((cls): [string, number] => [cls, cls === 'Paladin' || cls === 'Ranger' ? 2 : 1]);
CHARACTERS.everyone = classSample('everyone', 'Ode the Many', 'Human', EVERY, [
  ...EVERY.flatMap(([cls, level]) => (CLASSES[cls]?.own ?? []).filter(([at]) => at <= level).map(([at, title]): [string, FeatureOrigin['kind'], string, number] => [title, 'class', cls, at])),
  ['Shelter of the Faithful', 'background', 'Acolyte'],
], [13, 13, 14, 13, 14, 14], [0, 2], 12, {
  spellcasting: {
    class: 'Bard', ability: 'charisma', slots: slots([4, 3, 3, 3, 2]), pactSlots: { level: 1, total: 1, expended: 0 },
    spells: ([['Bard', 'Healing Word'], ['Cleric', 'Guidance'], ['Cleric', 'Bless'], ['Druid', 'Cure Wounds'], ['Paladin', 'Divine Favor'], ['Ranger', 'Detect Magic'], ['Sorcerer', 'Fire Bolt'], ['Sorcerer', 'Magic Missile'], ['Warlock', 'Expeditious Retreat'], ['Wizard', 'Mage Hand'], ['Wizard', 'Shield']] as const)
      .map(([cls, name]) => srdRow(name, { class: cls })),
  },
  inventory: [...['Longsword', 'Javelin', 'Chain Mail', 'Shield'].map((name) => item(name, { kind: KINDS[name], equippable: true, equipped: true, ...LIBRARY_DATA[name] })),
    ...['Holy symbol', 'Backpack', 'Bedroll', 'Blanket', 'Mess kit', 'Tinderbox', 'Torch', 'Rations', 'Waterskin', 'Hempen Rope', 'Grappling hook', 'Crowbar', 'Lantern, hooded', "Thieves' tools", "Healer's kit", 'Spellbook', 'Ink pen', 'Lute', 'Dice set', 'Component pouch']
      .map((name, i) => item(name, { kind: 'gear', quantity: name === 'Torch' || name === 'Rations' ? 10 : i === 13 ? 2 : 1 })),
    item('Potion of Healing', { kind: 'potion', quantity: 2 }), item('Ring of Jumping', { kind: 'ring', requiresAttunement: true, attuned: true })],
  currency: { pp: 2, gp: 145, ep: 0, sp: 30, cp: 12 },
  appearance: { age: 34, height: '5 ft 10', weight: '160 lb', eyes: 'grey', skin: 'tan', hair: 'black' },
  personality: { traits: 'I quote old river sayings in every situation.', ideals: 'Nobody is left behind.', bonds: 'I owe my life to the priest who took me in.', flaws: 'I judge others harshly, and myself even more.' },
  backstory: 'Ode was raised by the lantern keepers of a river town and learned to read the water before the letters.\n\nEvery teacher who passed through left something behind, a prayer, a chord, a way to hold a blade, until nobody could say what Ode was.\n\nWhen the river took the lower streets, Ode set out to find the people it carried off.\n\nThe road has taught the rest, and most of it the hard way.',
  alliesAndOrganizations: { name: 'The Lantern Keepers', description: LONG },
  treasure: 'A silver lantern that never needs oil.',
});
CHARACTERS.everyone = { ...CHARACTERS.everyone!, campaignId: 'dev-print' };

CHARACTERS['barbarian-fighter'] = classSample('barbarian-fighter', 'Korga', 'Tiefling', [['Barbarian', 5], ['Fighter', 1]], [
  ...(['Rage', 'Unarmored Defense', 'Reckless Attack', 'Danger Sense', 'Extra Attack', 'Fast Movement'] as const).map((title): [string, FeatureOrigin['kind'], string] => [title, 'class', 'Barbarian']),
  ['Frenzy', 'subclass', 'Path of the Berserker'], ['Fighting Style: Great Weapon Fighting', 'class', 'Fighter'], ['Second Wind', 'class', 'Fighter'],
  ['Hellish Resistance', 'species', 'Tiefling'], ['Infernal Legacy', 'species', 'Tiefling'], ['Grappler', 'feat', 'Grappler'], ['Shelter of the Faithful', 'background', 'Acolyte'],
], [18, 14, 16, 8, 12, 10], [0, 2], 12, { classes: [{ name: 'Barbarian', level: 5, subclass: 'Path of the Berserker' }, { name: 'Fighter', level: 1 }] });

const diviner = classSample('diviner', 'Ilsa', 'High Elf', [['Wizard', 6]], [
  ['Spellcasting', 'class', 'Wizard'], ['Arcane Recovery', 'class', 'Wizard'], ['Fey Ancestry', 'species', 'High Elf'], ['Trance', 'species', 'High Elf'], ['Shelter of the Faithful', 'background', 'Acolyte'],
], [8, 14, 14, 18, 12, 10], [3, 4], 6, { spellcasting: { class: 'Wizard', ability: 'intelligence', slots: slots([4, 3, 3]), spells: [] } });
const divinerData = diviner.data as { featuresAndTraits: unknown[] };
// Two d20 rolled after a long rest (an invented name: the feature itself is not in the SRD).
divinerData.featuresAndTraits.push({ name: 'Foreseen Rolls', source: 'Wizard', level: 2, description: '', foretold: { count: 2 }, origin: { kind: 'class', owner: 'Wizard' } });
CHARACTERS.diviner = diviner;

// The baseline for page one: two classes at level 12, three feats, a species with many traits and slots (feats of this sheet are invented).
const veteran = classSample('veteran', 'Tamsin Reed', 'Lightfoot Halfling', [['Paladin', 7], ['Sorcerer', 5]], [
  ...(['Divine Sense', 'Lay on Hands', 'Fighting Style: Defense', 'Spellcasting', 'Divine Smite', 'Divine Health', 'Extra Attack', 'Aura of Protection'] as const).map((title): [string, FeatureOrigin['kind'], string] => [title, 'class', 'Paladin']),
  ['Channel Divinity: Sacred Weapon', 'subclass', 'Oath of Devotion'], ['Aura of Devotion', 'subclass', 'Oath of Devotion'],
  ...(['Font of Magic', 'Metamagic'] as const).map((title): [string, FeatureOrigin['kind'], string] => [title, 'class', 'Sorcerer']),
  ['Dragon Ancestor', 'subclass', 'Draconic Bloodline'], ['Draconic Resilience', 'subclass', 'Draconic Bloodline'],
  ['Lucky', 'species', 'Halfling'], ['Brave', 'species', 'Halfling'], ['Halfling Nimbleness', 'species', 'Halfling'], ['Naturally Stealthy', 'species', 'Halfling'],
  ['Grappler', 'feat', 'Grappler'], ['Shelter of the Faithful', 'background', 'Acolyte'],
], [16, 10, 14, 10, 12, 18], [4, 5], 10, {
  classes: [{ name: 'Paladin', level: 7, subclass: 'Oath of Devotion' }, { name: 'Sorcerer', level: 5, subclass: 'Draconic Bloodline' }],
  spellcasting: {
    class: 'Paladin', ability: 'charisma', slots: slots([4, 3, 3, 2]),
    spells: ['Fire Bolt', 'Light', 'Mage Hand', 'Prestidigitation', 'Bless', 'Cure Wounds', 'Divine Favor', 'Magic Missile', 'Shield', 'Aid', 'Lesser Restoration', 'Misty Step', 'Scorching Ray', 'Fireball', 'Revivify']
      .map((name) => srdRow(name, { prepared: ['Bless', 'Cure Wounds', 'Aid', 'Lesser Restoration'].includes(name) })),
  },
  inventory: [...Object.entries({ '+1 Longsword': [3, 1], Javelin: [2, 4], 'Chain Mail': [55, 1], Shield: [6, 1], 'Holy Symbol': [1, 1], Backpack: [5, 1], Bedroll: [7, 1], 'Mess Kit': [1, 1], Tinderbox: [1, 1], Torch: [1, 10], Rations: [2, 5], Waterskin: [5, 1], 'Hempen Rope': [10, 1], 'Potion of Healing': [0.5, 2] })
    .map(([name, [weight, quantity]], i) => item(name, { kind: { ...KINDS, '+1 Longsword': 'weapon', 'Potion of Healing': 'potion' }[name] ?? 'gear', weight, quantity, ...(i < 4 && { equippable: true, equipped: true }), ...(name === '+1 Longsword' && { libraryItemId: 'plus1', subtype: 'Martial Melee Weapons' }), ...(name === 'Potion of Healing' && { libraryItemId: 'healing', useRoll: '2d4+2', heals: true }), ...LIBRARY_DATA[name] })),
    item('Ring of Jumping', { kind: 'ring', libraryItemId: 'jumping', weight: 0, requiresAttunement: true, attuned: true, notes: 'Warm to the touch near water.' }),
    item('Cloak of Protection', { kind: 'wondrous', libraryItemId: 'cloak', weight: 1, equippable: true, equipped: true, requiresAttunement: true, attuned: true }),
    item('Wand of Magic Missiles', { kind: 'wand', libraryItemId: 'wand', charges: { max: 7, used: 2, recharge: 'dawn', rechargeRoll: '1d6+1' } }),
    item('Bag of Holding', { kind: 'wondrous', libraryItemId: 'bag', weight: 15 })],
  currency: { pp: 2, gp: 145, ep: 0, sp: 30, cp: 12 },
  appearance: { age: 34, height: '3 ft 2', weight: '42 lb', eyes: 'green', hair: 'brown' },
  personality: {
    traits: 'I keep a list of every debt, owed to me or by me, and I read it over before I sleep.\nI quote old river sayings at the worst possible moment and then explain them.',
    ideals: 'Nobody is left behind, not even someone who has earned it.\nA promise made by lantern light binds me until the flame goes out or the deed is done.',
    bonds: 'The lantern of my temple is the only thing I saved from the flood, and I will carry it home.\nOld Perrin taught me to trim a wick and hold my tongue. I owe him both lessons.',
    flaws: 'I trust too fast, and I am hurt and surprised every time it goes wrong.\nI cannot walk past a locked chapel door without wanting to know who locked it.',
  },
  alliesAndOrganizations: { name: 'The Lantern Keepers', description: 'A small order of ferry priests and lamplighters along the river. Their houses give her a bed, a meal and the news of the road, and expect the same from her in return.' },
  backstory: [
    'Tamsin Reed grew up in Alderford, a river town where the houses stand on stilts and every child can pole a boat before it can spell its own name. Her parents mended nets. She was the fifth of six, small even for a halfling, and quick enough to be forgotten at supper unless she shouted.',
    'When she was nine she began carrying oil for the temple lamplighter, an old man named Perrin who kept the lanterns along the flood walls. He gave her bread and stories for it. From him she learned that a lamp is a promise to whoever is still out on the water, and that a keeper does not go to bed while one boat is missing.',
    'The winter she turned thirty the river rose in a single night. It took the lower streets, the net sheds and the house she was born in. Perrin went out with the ferry to fetch the families on the roofs and did not come back. Tamsin stood on the wall until morning with the last lantern still burning, and there she swore her oath: to go looking for whoever the water carries off, however far it takes them.',
    'Something answered. She has never been sure whether it was the river goddess, the old man or only her own stubbornness, but since that night her blade shines when she means what she says. The sorcery came later and frightened her more, a warmth under the skin that lights candles when she is angry and once set a tablecloth on fire at a wedding.',
    'She has walked the roads for four years now. Some of the people she searched for she has brought home. Some she has only been able to name to their families. She writes every one of them in the back of her prayer book, and she has not yet found Perrin.',
  ].join('\n\n'),
  treasure: 'A silver locket with a river stone in it.',
});
(veteran.data as { featuresAndTraits: unknown[] }).featuresAndTraits.push(
  { name: 'Lantern Vigil', source: 'Feat', level: 4, description: 'You have advantage on saving throws against being frightened while you carry a lit lantern.', origin: { kind: 'feat', owner: 'Lantern Vigil' } },
  { name: 'River Stride', source: 'Feat', level: 8, description: 'As a bonus action, you can cross up to 15 feet of water as if it were solid ground.', uses: { max: 3, used: 0, recharge: 'long' }, origin: { kind: 'feat', owner: 'River Stride' } },
);
CHARACTERS.veteran = { ...veteran, campaignId: 'dev-print' };

// The stress sample: a cleric with 30 spells and 40 things carried.
const CLERIC = [
  'Guidance', 'Light', 'Sacred Flame', 'Spare the Dying', 'Thaumaturgy',
  'Bless', 'Cure Wounds', 'Detect Magic', 'Guiding Bolt', 'Healing Word', 'Sanctuary', 'Shield of Faith',
  'Aid', 'Hold Person', 'Lesser Restoration', 'Prayer of Healing', 'Silence', 'Spiritual Weapon',
  'Daylight', 'Dispel Magic', 'Mass Healing Word', 'Protection from Energy', 'Revivify', 'Spirit Guardians',
  'Banishment', 'Death Ward', 'Freedom of Movement', 'Guardian of Faith', 'Flame Strike', 'Raise Dead',
];
const hoard = classSample('hoard', 'Mother Ansa', 'Hill Dwarf', [['Cleric', 9]], [
  ['Spellcasting', 'class', 'Cleric'], ['Channel Divinity', 'class', 'Cleric'], ['Destroy Undead', 'class', 'Cleric'], ['Disciple of Life', 'subclass', 'Life Domain'],
  ['Dwarven Resilience', 'species', 'Dwarf'], ['Stonecunning', 'species', 'Dwarf'], ['Shelter of the Faithful', 'background', 'Acolyte'],
], [14, 10, 14, 10, 18, 12], [4, 5], 8, {
  spellcasting: { class: 'Cleric', ability: 'wisdom', slots: slots([4, 3, 3, 3, 1]), spells: CLERIC.map((name) => srdRow(name, ['Bless', 'Cure Wounds'].includes(name) ? { alwaysPrepared: true } : {})) },
  inventory: [...PACK, ...PACK.slice(5, 23), 'Amulet of Health'].map((name, i) => item(name, {
    kind: name === 'Amulet of Health' ? 'wondrous' : KINDS[name] ?? 'gear', quantity: i > 20 ? (i % 4) + 1 : 1,
    ...(i < 3 && { equippable: true, equipped: true }), ...(name === 'Ring of Jumping' && { libraryItemId: 'jumping', requiresAttunement: true, attuned: true }),
    ...(name === 'Amulet of Health' && { libraryItemId: 'amulet' }),
    notes: i % 9 === 0 ? 'Marked with the sign of the lantern.' : '',
  })),
  currency: { pp: 2, gp: 1450, ep: 0, sp: 86, cp: 14 }, backstory: LONG.repeat(5),
  appearance: { age: 140, height: '4 ft 4', weight: '150 lb', eyes: 'grey' },
  personality: { traits: 'I hum while I work.', ideals: 'Mercy first.', bonds: 'My temple at the ford.', flaws: 'I never admit I am tired.' },
});
CHARACTERS.hoard = { ...hoard, campaignId: 'dev-print' };

// Every case the printed Inventory's columns meet: pieces to tick (4, 6, 20), ammunition worn, a long name, notes, a typed damage text, a price, charges.
const pouches = classSample('pouches', 'Bram Ashby', 'Human', [['Fighter', 5]], [['Second Wind', 'class', 'Fighter'], ['Shelter of the Faithful', 'background', 'Acolyte']], [16, 14, 14, 10, 12, 10], [0, 2], 10, {
  inventory: [
    item('Longsword', { value: 15, kind: 'weapon', equippable: true, equipped: true, weight: 3 }),
    item('Ceremonial greatsword of the Order of the Ferry Lamplighters', { value: 1500, kind: 'weapon', damage: '2d6 slashing', properties: ['heavy', 'two-handed'], equippable: true, weight: 6, notes: 'Carried at the river feast only.' }),
    item('Dagger', { value: 2, kind: 'weapon', quantity: 2, equippable: true, weight: 1 }),
    item('Hooked chain', { value: 10, kind: 'weapon', damage: '1d4 sonic', equippable: true, weight: 4 }),
    item('Arrows', { value: 0.05, kind: 'ammunition', quantity: 20, equippable: true, equipped: true, weight: 0.05 }),
    item('Crossbow bolts', { value: 0.05, kind: 'ammunition', quantity: 8, equippable: true, equipped: true, weight: 0.075 }),
    item('Chain Mail', { value: 75, kind: 'armor', equippable: true, equipped: true, weight: 55 }),
    item('Shield', { value: 10, kind: 'shield', equippable: true, equipped: true, weight: 6 }),
    item('Potion of Healing', { value: 50, kind: 'potion', libraryItemId: 'healing', quantity: 4, useRoll: '2d4+2', heals: true, weight: 0.5 }),
    item('Antitoxin', { kind: 'potion', quantity: 6, value: 50, weight: 0 }),
    item('Spell Scroll of Bless', { value: 75, kind: 'scroll', weight: 0, notes: 'Bought at the temple in Alderford.' }),
    item("Healer's Kit", { value: 5, kind: 'gear', consumable: true, charges: { max: 10, used: 3, recharge: 'none' }, weight: 3 }),
    item('Hempen rope', { value: 1, kind: 'gear', weight: 10 }),
  ],
  currency: { pp: 0, gp: 37, ep: 0, sp: 5, cp: 9 },
});
CHARACTERS.pouches = { ...pouches, campaignId: 'dev-print' };

// The player's wizard of level 7 (brief 56): about 25 spells and 20 items.
CHARACTERS['wizard-7'] = classSample('wizard-7', 'Ilse Marwen', 'High Elf', [['Wizard', 7]], [
  ...CLASSES.Wizard!.own.map(([at, title]): [string, FeatureOrigin['kind'], string, number] => [title, 'class', 'Wizard', at]),
  ...CLASSES.Wizard!.sub[1].filter(([at]) => at <= 7).map(([at, title]): [string, FeatureOrigin['kind'], string, number] => [title, 'subclass', CLASSES.Wizard!.sub[0], at]),
  ['Fey Ancestry', 'species', 'Elf'], ['Trance', 'species', 'Elf'], ['Shelter of the Faithful', 'background', 'Acolyte'],
], [8, 14, 14, 18, 12, 10], [3, 4], 6, {
  classes: [{ name: 'Wizard', level: 7, subclass: 'School of Evocation' }], background: 'Sage',
  spellcasting: {
    class: 'Wizard', ability: 'intelligence', slots: { ...slots([4, 3, 3, 1]), '1': { total: 4, expended: 1 }, '3': { total: 3, expended: 1 } },
    spells: ['Fire Bolt', 'Light', 'Mage Hand', 'Prestidigitation', 'Ray of Frost', 'Detect Magic', 'Expeditious Retreat', 'Feather Fall', 'Find Familiar', 'Magic Missile', 'Shield', 'Hold Person', 'Misty Step', 'Scorching Ray', 'Silence', 'Counterspell', 'Daylight', 'Dispel Magic', 'Fireball', 'Protection from Energy', 'Banishment', 'Greater Invisibility', 'Death Ward', 'Freedom of Movement', 'Guardian of Faith'].map((name, i) => srdRow(name, { class: 'Wizard', prepared: i % 2 === 0 })),
  },
  inventory: [
    ...['Quarterstaff', 'Dagger', 'Ring of Jumping', 'Wand of Magic Missiles', 'Cloak of Protection', 'Potion of Healing', 'Spellbook', 'Component pouch', 'Backpack', 'Bedroll', 'Mess kit', 'Tinderbox', 'Torch', 'Rations', 'Waterskin', 'Ink pen', 'Ink', 'Parchment', 'Rope, hempen', 'Lantern, hooded']
      .map((name, i) => item(name, {
        kind: ({ Quarterstaff: 'weapon', Dagger: 'weapon', 'Ring of Jumping': 'ring', 'Wand of Magic Missiles': 'wand', 'Cloak of Protection': 'wondrous', 'Potion of Healing': 'potion' } as Record<string, string>)[name] ?? 'gear',
        quantity: name === 'Torch' ? 10 : name === 'Rations' ? 5 : name === 'Parchment' ? 20 : name === 'Potion of Healing' ? 2 : 1,
        ...(i < 2 && { equippable: true, equipped: true }), ...((name === 'Ring of Jumping' || name === 'Cloak of Protection') && { equippable: true, equipped: true, requiresAttunement: true, attuned: true }),
      })),
  ],
  currency: { pp: 0, gp: 85, ep: 0, sp: 14, cp: 6 },
  attacks: [attack('Quarterstaff', 2, '1d6-1', 'bludgeoning'), attack('Dagger', 5, '1d4+2', 'piercing', { properties: ['thrown 20/60'] })],
  personality: { traits: 'I use polysyllabic words.', ideals: 'Knowledge.', bonds: 'My spellbook.', flaws: 'I speak without thinking.' },
});

// Two casting classes with their own abilities, and a feat's spell with a third.
const twin = classSample('twin', 'Brother Teck', 'Human', [['Cleric', 5], ['Wizard', 3]], [
  ['Spellcasting', 'class', 'Cleric'], ['Channel Divinity', 'class', 'Cleric'], ['Arcane Recovery', 'class', 'Wizard'], ['Shelter of the Faithful', 'background', 'Acolyte'],
], [10, 12, 14, 16, 17, 14], [4, 5], 8, {
  spellcasting: {
    class: 'Cleric', ability: 'wisdom', slots: slots([4, 3, 3, 2]),
    spells: [
      ...['Guidance', 'Sacred Flame', 'Bless', 'Guiding Bolt', 'Hold Person', 'Spirit Guardians'].map((name) => srdRow(name, { class: 'Cleric' })),
      ...['Fire Bolt', 'Ray of Frost', 'Magic Missile', 'Shield', 'Misty Step', 'Scorching Ray'].map((name) => srdRow(name, { class: 'Wizard' })),
      srdRow('Feather Fall', { ability: 'cha', fromChoice: { feature: 'feat:magic initiate:magic initiate', option: '' } }),
    ],
  },
});
CHARACTERS.twin = { ...twin, campaignId: 'dev-print' };


// The magic items of the veteran and the hoard as the library has them, their texts from the SRD 5.1.
const MAGIC_ITEMS = ([
  ['plus1', '+1 Longsword', 'weapon', 'uncommon', false, 'You have a +1 bonus to attack and damage rolls made with this magic weapon.'],
  ['cloak', 'Cloak of Protection', 'wondrous', 'uncommon', true, 'You gain a +1 bonus to AC and saving throws while you wear this cloak.'],
  ['wand', 'Wand of Magic Missiles', 'wand', 'uncommon', false, 'This wand has 7 charges. While holding it, you can use an action to expend 1 or more of its charges to cast the magic missile spell from it. For 1 charge, you cast the 1st-level version of the spell. You can increase the spell slot level by one for each additional charge you expend.\n\nThe wand regains 1d6 + 1 expended charges daily at dawn. If you expend the wand\u2019s last charge, roll a d20. On a 1, the wand crumbles into ashes and is destroyed.'],
  ['bag', 'Bag of Holding', 'wondrous', 'uncommon', false, 'This bag has an interior space considerably larger than its outside dimensions, roughly 2 feet in diameter at the mouth and 4 feet deep. The bag can hold up to 500 pounds, not exceeding a volume of 64 cubic feet. The bag weighs 15 pounds, regardless of its contents. Retrieving an item from the bag requires an action.\n\nIf the bag is overloaded, pierced, or torn, it ruptures and is destroyed, and its contents are scattered in the Astral Plane. If the bag is turned inside out, its contents spill forth, unharmed, but the bag must be put right before it can be used again. Breathing creatures inside the bag can survive up to a number of minutes equal to 10 divided by the number of creatures (minimum 1 minute), after which time they begin to suffocate.\n\nPlacing a bag of holding inside an extradimensional space created by a handy haversack, portable hole, or similar item instantly destroys both items and opens a gate to the Astral Plane. The gate originates where the one item was placed inside the other. Any creature within 10 feet of the gate is sucked through it to a random location on the Astral Plane. The gate then closes. The gate is one-way only and can\u2019t be reopened.'],
  ['jumping', 'Ring of Jumping', 'ring', 'uncommon', true, 'While wearing this ring, you can cast the jump spell from it as a bonus action at will, but can target only yourself when you do so.'],
  ['healing', 'Potion of Healing', 'potion', 'common', false, 'A character who drinks the magical red fluid in this vial regains 2d4 + 2 hit points. Drinking or administering a potion takes an action.'],
  ['amulet', 'Amulet of Health', 'wondrous', 'rare', true, 'Your Constitution score is 19 while you wear this amulet. It has no effect on you if your Constitution is already 19 or higher.'],
] as const).map(([id, name, kind, rarity, requiresAttunement, description]) => ({ id, name, source: 'srd', campaignId: null, baseItemId: null, kind, subtype: null, rarity, requiresAttunement, attunementNote: null, updatedAt: '2026-12-26', description,
  damage: id === 'plus1' ? '1d8 slashing' : null, properties: id === 'plus1' ? ['Versatile (1d10)'] : [], bonus: id === 'plus1' ? 1 : null }));

const answers = api as unknown as Record<string, unknown>;
answers.listCampaignItems = async () => MAGIC_ITEMS;
answers.getCampaignItem = async (_campaign: string, id: string) => MAGIC_ITEMS.find((found) => found.id === id);
answers.getCharacter = async (id: string) => ({ character: CHARACTERS[id] ?? CHARACTERS.small });
answers.getServerConfig = async () => ({ sheetForm: { available: true } });
answers.listCampaignSpells = async () => SRD_LIST;
answers.getCampaignSpell = async (_campaign: string, id: string) => SRD_SPELLS.find((spell) => spell.id === id);
queryClient.setQueryData(queryKeys.campaignSpells('dev-print'), SRD_LIST);
// The app may have asked (and failed, with no server here) before this page loaded.
queryClient.setQueryData(queryKeys.serverConfig, { sheetForm: { available: true } });

export default function PrintDev() {
  if (useParams().id === 'blank-sheet') return <Navigate to="/dev/print/blank?show=blank" replace />;
  return <CharacterPrintPage />;
}
