// The sample creature of the picture mocks (SRD 5.1) and the pictures draw.mjs made.
import type { NpcStatBlock } from '@/types';

const ART = import.meta.glob<string>('./*.webp', { eager: true, query: '?url', import: 'default' });
/** Three of the library's own symbols (game-icons.net), for pictures that are no painting. */
const SYMBOLS = import.meta.glob<string>('/src/assets/library-icons/choice-{wolf-head,spiked-dragon-head,tombstone}.svg', { eager: true, query: '?url', import: 'default' });
export const SYMBOL_ART = Object.fromEntries(Object.entries(SYMBOLS).map(([path, url]) => [path.replace(/.*\/|\.svg$/g, ''), url]));
/** The pictures draw.mjs made, by name; anything else has no picture. */
export const tokenArt = (name: string): string => ART[`./${name}.webp`] ?? '';

export const CAPTAIN_BLOCK = {
  creatureType: 'Medium humanoid (any race)', challengeRating: '2', alignment: 'Any non-lawful alignment', xp: 450,
  ac: 15, speed: '30 ft.', hpMax: 65, hitDice: '10d8+20', armorDescription: 'Studded leather', languages: 'Any two languages', senses: 'passive Perception 10',
  abilities: { str: 15, dex: 16, con: 14, int: 14, wis: 11, cha: 14 }, savingThrows: { str: 4, dex: 5, wis: 2 }, skills: { athletics: 4, deception: 4 },
  actions: [
    { name: 'Multiattack', description: 'The captain makes three melee attacks: two with its scimitar and one with its dagger. Or the captain makes two ranged attacks with its daggers.' },
    { name: 'Scimitar', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.' },
    { name: 'Dagger', description: 'Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage.' },
  ],
  reactions: [{ name: 'Parry', description: 'The captain adds 2 to its AC against one melee attack that would hit it. To do so, the captain must see the attacker and be wielding a melee weapon.' }],
} as unknown as NpcStatBlock;
