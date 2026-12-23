// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S5b for /dev/sheet (./part.ts): the states of bogen-zustaende and bogen-offen/1 and 5. */

import { createElement } from 'react';
import type { SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { Character } from '@/types';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import { DEV_LIVE } from './live';
import type { DevCase, DevPart } from './part';

const score = (value: number) => ({ score: value, modifier: Math.floor((value - 10) / 2) });

function who(id: string, name: string, cls: string, scores: number[], proficient: number[], more: object, campaignId: string | null = null): Character {
  const keys = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
  const data = {
    characterName: name, class: cls, level: 5, race: 'Human', classes: [{ name: cls, level: 5 }], proficiencyBonus: 3,
    stats: Object.fromEntries(keys.map((key, i) => [key, score(scores[i]!)])),
    savingThrows: Object.fromEntries(keys.map((key, i) => [key, { proficient: proficient.includes(i), bonus: score(scores[i]!).modifier + (proficient.includes(i) ? 3 : 0) }])),
    skills: {}, speed: 30, inventory: [], conditions: [],
    attacks: [{ name: 'Longsword', damage: '1d8+4', attackBonus: 7, damageType: 'slashing', range: 5 }], ...more,
  };
  return { id, name, gameSystem: 'FIFTH_EDITION', campaignId, data } as unknown as Character;
}

const paladin = (id: string, more: object) => who(id, 'Aldric', 'Paladin', [18, 10, 14, 9, 12, 16], [4, 5], { armorClass: 18, ...more });
const down = (id: string, successes: number, failures: number) => paladin(id, { hp: { current: 0, maximum: 44, temporary: 0 }, deathSaves: { successes, failures } });
const live = (over: Partial<SheetLive>): DevCase['props'] => ({ live: { ...DEV_LIVE, ...over } });

const BEAR_ABILITIES = { str: score(19), dex: score(10), con: score(16), int: score(9), wis: score(12), cha: score(16) };
const BEAR: SheetForm = {
  abilities: BEAR_ABILITIES,
  ac: 11, speeds: { walk: 40, climb: 30 }, keepsProficiencies: true, timeLeft: '4 hours left', onRevert: () => {},
  attacks: [
    { name: 'Bite', damage: '1d8+4', attackBonus: 6, damageType: 'piercing', range: 5 },
    { name: 'Claws', damage: '2d6+4', attackBonus: 6, damageType: 'slashing', range: 5 },
  ],
  skills: Object.fromEntries(FIFTH_EDITION_SKILLS.map((skill) => [skill.key, { bonus: BEAR_ABILITIES[skill.ability].modifier, proficient: false }])),
  saves: Object.fromEntries(Object.entries(BEAR_ABILITIES).map(([a, s]) => [a, a === 'wis' || a === 'int' ? { bonus: s.modifier + 3, proficient: true } : { bonus: s.modifier, proficient: false }])),
  printed: {
    size: 'Large', creatureType: 'beast', challengeRating: '1', ac: 11, speed: '40 ft., climb 30 ft.', abilities: { str: 19, dex: 10, con: 16, int: 2, wis: 12, cha: 7 },
    senses: 'passive Perception 13',
    traits: [{ name: 'Keen Smell', description: 'The bear has advantage on Wisdom (Perception) checks that rely on smell.' }],
    actions: [{ name: 'Multiattack', description: 'The bear makes two attacks: one with its bite and one with its claws.' }],
  },
} as unknown as SheetForm;

const tamsin = who('tamsin', 'Tamsin', 'Druid', [10, 14, 13, 12, 16, 8], [3, 4], {
  armorClass: 14,
  hp: { current: 45, maximum: 59, temporary: 0, form: { name: 'Brown Bear', current: 34, maximum: 34, effectId: 'e1', creatureId: 'm1', mind: 'own', ability: 'wis', source: { kind: 'feature', name: 'Wild Shape' } } },
}, 'k1');

const part: DevPart = {
  cases: [
    {
      id: 'dying', title: 'Dying, on its turn', character: down('dying', 1, 2),
      props: live({ deathSave: { ...DEV_LIVE.deathSave, due: true } }),
    },
    { id: 'view-long', title: 'View only, scrolled', character: paladin('view-long', { hp: { current: 38, maximum: 44, temporary: 5 } }), fight: true, props: { onRoll: undefined, live: undefined }, content: { sheet: () => createElement('div', { style: { height: '60rem' } }) } },
    { id: 'stable', title: 'Stable', character: down('stable', 3, 1) },
    { id: 'dead', title: 'Dead', character: down('dead', 0, 3) },
    { id: 'dying-view', title: 'Dying, as another player sees it', character: down('dying-view', 1, 2), props: { onRoll: undefined, live: undefined } },
    { id: 'tamsin', title: 'As a Brown Bear (druid)', character: tamsin, props: { form: BEAR } },
    {
      id: 'concentration', title: 'Concentration in danger',
      character: paladin('concentration', { hp: { current: 34, maximum: 44, temporary: 0 }, concentration: { spell: 'Bless' } }),
      props: live({ concentrationCheck: { dc: 10, damage: 9, spell: 'Bless' } }),
    },
    {
      id: 'proposal', title: 'A death save to accept', character: down('proposal', 1, 1),
      props: live({ deathSave: { ...DEV_LIVE.deathSave, pending: { text: 'Rolled 14: a success. Apply it?', accept: () => {} } }, pendingHeal: { item: 'Potion of Healing', amount: 7 } }),
    },
  ],
};

export default part;
