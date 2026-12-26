// A real-looking paladin (the sketch's Aldric) for the sheet's model tests.
import type { SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import type { Character, NpcStatBlock } from '@/types';
import type { EffectView } from '@/types/effects';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';

const stat = (score: number, modifier: number) => ({ score, modifier });

export const aldric = {
  characterName: 'Aldric', class: 'Paladin', level: 5, race: 'Human', alignment: 'Lawful Good', proficiencyBonus: 3,
  classes: [{ name: 'Paladin', level: 5 }],
  stats: {
    strength: stat(18, 4), dexterity: stat(10, 0), constitution: stat(14, 2),
    intelligence: stat(9, -1), wisdom: stat(12, 1), charisma: stat(16, 3),
  },
  savingThrows: {
    strength: { proficient: false, bonus: 4 }, dexterity: { proficient: false, bonus: 0 }, constitution: { proficient: false, bonus: 2 },
    intelligence: { proficient: false, bonus: -1 }, wisdom: { proficient: true, bonus: 4 }, charisma: { proficient: true, bonus: 6 },
  },
  skills: {},
  hp: { current: 38, maximum: 44, temporary: 5 },
  armorClass: 18, speed: 30,
  inventory: [], attacks: [{ name: 'Longsword', damage: '1d8+4', attackBonus: 7, damageType: 'slashing', range: 5 }],
  spellcasting: { ability: 'charisma', spellSlots: { '1': { total: 4, used: 0 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] },
  concentration: { spell: 'Bless' },
  conditions: ['Deafened'],
  inspiration: true,
};

export const character = (data: object = aldric, extra: Partial<Character> = {}): Character =>
  ({ id: 'c1', name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null, data, ...extra } as unknown as Character);

export const effect = (name: string, over: Partial<EffectView> = {}): EffectView =>
  ({ id: name, targetCharacterId: 'c1', pending: false, hidden: false, effect: { name, source: { kind: 'spell', name }, modifiers: [] }, ...over } as unknown as EffectView);

/** Aldric as a Brown Bear (Wild Shape): the sheet's `hp.form` and what the server works out of it (`form`). */
export const inForm = (effectId = 'e1') => character(
  { ...aldric, hp: { ...aldric.hp, form: { name: 'Brown Bear', current: 34, maximum: 34, effectId, creatureId: 'm1', mind: 'own', ability: 'wis', source: { kind: 'feature', name: 'Wild Shape' } } } },
  { campaignId: 'k1' },
);

const score = (value: number) => ({ score: value, modifier: Math.floor((value - 10) / 2) });
export const bear = {
  abilities: { str: score(19), dex: score(10), con: score(16), int: score(9), wis: score(12), cha: score(16) },
  ac: 11, speeds: { walk: 40 }, attacks: [], keepsProficiencies: true, printed: {} as NpcStatBlock,
  saves: Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((a) => [a, { bonus: 0, proficient: false }])),
  skills: Object.fromEntries(FIFTH_EDITION_SKILLS.map((skill) => [skill.key, { bonus: 0, proficient: false }])),
} as unknown as SheetForm;
