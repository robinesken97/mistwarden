// Added for Mistwarden on 2026-12-25.
/** /dev/print/:id (small | large | caster): the print page on sample characters, without a server. */

import CharacterPrintPage from '@/pages/CharacterPrintPage';
import { api } from '@/services/api';
import { queryKeys } from '@/hooks/queries';
import { queryClient } from '@/lib/queryClient';
import type { Character } from '@/types';
import { sheet } from './sheet/aldric';
import spells from './sheet/spells';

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
  feature('Alert', 'Feat', 'You gain a +5 bonus to initiative.'),
  feature('Lucky charm', 'Gift of the river folk', 'Once per day the charm grows warm.'),
];

const LONG = 'Raised by the lantern keepers of the river town, she learned to read the water before she learned to read letters. ';
const PACK = ['Longsword', 'Shield', 'Chain Mail', 'Javelin', 'Potion of Healing', 'Rope, hempen', 'Torch', 'Bedroll', 'Mess kit', 'Tinderbox', 'Rations', 'Waterskin', 'Holy symbol', 'Ring of Jumping', 'Wand of Magic Missiles', 'Grappling hook', 'Crowbar', 'Hammer', 'Piton', 'Lantern, hooded', 'Oil flask', 'Backpack'];

const KINDS: Record<string, string> = { Longsword: 'weapon', Shield: 'shield', 'Chain Mail': 'armor', Javelin: 'weapon', 'Potion of Healing': 'potion', 'Ring of Jumping': 'ring', 'Wand of Magic Missiles': 'wand' };

const CHARACTERS: Record<string, Character> = {
  small: sheet('Bryn', 'Fighter', 1, [16, 14, 14, 10, 12, 8], [0, 2], {
    background: 'Soldier', alignment: 'Neutral good', armorClass: 16, hp: { current: 12, maximum: 12, temporary: 0 },
    hitDice: hitDice('d10', 1, 'Fighter'), skills: { athletics: { proficient: true }, perception: { proficient: true } },
    attacks: [attack('Longsword', 5, '1d8+3', 'slashing'), attack('Handaxe', 5, '1d6+3', 'slashing', { range: 20 })],
    inventory: [item('Longsword', { equippable: true, equipped: true, weight: 3 }), item('Shield', { equippable: true, equipped: true, weight: 6 }), item('Rope, hempen', { weight: 10 })],
    currency: { pp: 0, gp: 10, ep: 0, sp: 0, cp: 0 },
    featuresAndTraits: [feature('Second Wind', 'Fighter', 'You have a limited well of stamina that you can draw on to protect yourself from harm.')],
    proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons', tools: 'Vehicles (land)', languages: 'Common, Dwarvish' },
  }),
  large: sheet('Aldric', 'Paladin', 5, [18, 10, 14, 9, 12, 16], [4, 5], {
    hp: { current: 38, maximum: 44, temporary: 5 }, armorClass: 18, inspiration: true,
    spellcasting: { class: 'Paladin', ability: 'charisma', slots: { '1': { total: 4, expended: 0 }, '2': { total: 2, expended: 0 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] },
    race: 'Half-Elf', background: 'Acolyte', alignment: 'Lawful good', playerName: 'Sam', experiencePoints: 6500, level: 5, darkvisionFeet: 60,
    hitDice: hitDice('d10', 5, 'Paladin'), deathSaves: { successes: 1, failures: 2 }, conditions: ['Deafened', 'Poisoned', 'Prone'], exhaustionLevel: 1,
    skills: { athletics: { proficient: true }, insight: { proficient: true }, religion: { proficient: true, expertise: true } },
    customSkills: [{ name: 'River lore', ability: 'wisdom', proficient: true }],
    attacks: [attack('Longsword', 7, '1d8+4', 'slashing', { properties: ['versatile'], additionalDamage: [{ damageRoll: '1d8', damageType: 'radiant', label: 'Divine Smite' }] }), attack('Javelin', 7, '1d6+4', 'piercing', { properties: ['thrown 30/120'] }), attack('Dagger', 7, '1d4+4', 'piercing', { properties: ['finesse', 'light', 'thrown 20/60'] }), attack('Dagger (Off-hand)', 7, '1d4', 'piercing', { properties: ['finesse', 'light', 'thrown 20/60', 'bonus action'] }), attack('Fire flask', 5, '1d4', 'fire', { range: 20 })],
    inventory: [...PACK, ...PACK.slice(5, 16)].map((name, i) => item(name, { kind: KINDS[name] ?? 'gear', quantity: (i % 4) + 1, equippable: i < 3, equipped: i < 3, notes: i % 7 === 0 ? 'Marked with the sign of the lantern.' : '' })),
    currency: { pp: 2, gp: 145, ep: 0, sp: 8, cp: 4 },
    featuresAndTraits: PALADIN_FEATURES,
    proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons', tools: 'None', languages: 'Common, Elvish, Celestial' },
    appearance: { age: '34', height: '5 ft 10 in', weight: '160 lb', eyes: 'Grey', skin: 'Tan', hair: 'Black' },
    personality: { traits: 'I quote old river sayings in every situation.', ideals: 'Charity. I always try to help those in need.', bonds: 'I owe my life to the priest who took me in.', flaws: 'I judge others harshly, and myself even more.' },
    backstory: LONG.repeat(14),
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

const answers = api as unknown as Record<string, unknown>;
answers.getCharacter = async (id: string) => ({ character: CHARACTERS[id] ?? CHARACTERS.small });
answers.getServerConfig = async () => ({ sheetForm: { available: true } });
// The app may have asked (and failed, with no server here) before this page loaded.
queryClient.setQueryData(queryKeys.serverConfig, { sheetForm: { available: true } });

export default function PrintDev() {
  return <CharacterPrintPage />;
}
