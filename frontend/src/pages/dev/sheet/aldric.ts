// Added for Mistwarden on 2026-12-25.
/** The sample sheets of /dev/sheet that /dev/themes-table shows in its panel too: Aldric, and a maker of others. */

import type { Character } from '@/types';
import type { EffectView } from '@/types/effects';
import effects from './effects';
import fight from './fight';
import head from './head';
import inventory from './inventory';
import menu from './menu';
import type { DevPart } from './part';
import rest from './rest';
import spells from './spells';
import states from './states';
import features from './features';
import rules from './rules';

export const PARTS: DevPart[] = [fight, rest, inventory, spells, effects, states, menu, head, features, rules];
export const fromParts = <K extends 'data' | 'live' | 'content'>(key: K) => Object.assign({}, ...PARTS.map((part) => part[key])) as NonNullable<DevPart[K]>;

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
export function sheet(name: string, cls: string, level: number, scores: number[], proficient: number[], more: object): Character {
  const keys = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
  const prof = 2 + Math.floor((level - 1) / 4);
  const data = {
    characterName: name, class: cls, level, race: 'Human', classes: [{ name: cls, level }], proficiencyBonus: prof,
    stats: Object.fromEntries(keys.map((k, i) => [k, stat(scores[i]!)])),
    savingThrows: Object.fromEntries(keys.map((k, i) => [k, { proficient: proficient.includes(i), bonus: stat(scores[i]!).modifier + (proficient.includes(i) ? prof : 0) }])),
    skills: {}, speed: 30, inventory: [], attacks: [], conditions: [], ...more,
  };
  return { id: name, name, gameSystem: 'FIFTH_EDITION', campaignId: null, data } as unknown as Character;
}

export const paladin = (hp: number, more: object = {}) => sheet('Aldric', 'Paladin', 5, [18, 10, 14, 9, 12, 16], [4, 5], {
  hp: { current: hp, maximum: 44, temporary: hp ? 5 : 0 }, armorClass: 18, conditions: ['Deafened'], concentration: { spell: 'Bless' }, inspiration: true,
  spellcasting: { ability: 'charisma', slots: { '1': { total: 4, expended: 0 } }, spells: [{ name: 'Bless', level: 1, prepared: true }] }, ...more, ...fromParts('data'),
});

/** What is on Aldric. */
export const EFFECTS: EffectView[] = [
  // Bless is the one Aldric concentrates on himself.
  ...['Bless', 'Shield of Faith', 'Aid'].map((name) => ({ id: name, targetCharacterId: 'Aldric', pending: false, hidden: false, remainingRounds: null, ...(name === 'Bless' && { concentration: true, sourceCharacterId: 'Aldric' }), effect: { name, source: { kind: 'spell', name }, modifiers: [] } }) as unknown as EffectView),
  ...PARTS.flatMap((part) => part.effects ?? []),
];
