// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S5b for /dev/sheet (./part.ts): the states of bogen-zustaende and bogen-offen/1 and 5. */

import type { SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { Character } from '@/types';
import type { EffectView } from '@/types/effects';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import fight from './fight';
import inventory from './inventory';
import { DEV_LIVE } from './live';
import type { DevCase, DevPart } from './part';
import spells from './spells';

const score = (value: number) => ({ score: value, modifier: Math.floor((value - 10) / 2) });

function who(id: string, name: string, cls: string, level: number, scores: number[], proficient: number[], more: object, campaignId: string | null = null): Character {
  const keys = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
  const data = {
    characterName: name, class: cls, level, race: 'Human', classes: [{ name: cls, level }], proficiencyBonus: 3,
    stats: Object.fromEntries(keys.map((key, i) => [key, score(scores[i]!)])),
    savingThrows: Object.fromEntries(keys.map((key, i) => [key, { proficient: proficient.includes(i), bonus: score(scores[i]!).modifier + (proficient.includes(i) ? 3 : 0) }])),
    skills: {}, speed: 30, inventory: [], conditions: [], ...more,
  };
  return { id, name, gameSystem: 'FIFTH_EDITION', campaignId, data } as unknown as Character;
}

// The other tabs' Aldric (the page merges the parts in this order), with his javelins at hand as the sketches draw them.
const own = { ...fight.data, ...inventory.data } as { inventory: Array<{ name: string }> };
// No stored attack: Divine Smite is offered on the Longsword derived from the inventory.
const ALDRIC = { ...own, attacks: [], inventory: own.inventory.map((item) => (item.name === 'Javelin' ? { ...item, equipped: true } : item)) };
const paladin = (id: string, more: object) => who(id, 'Aldric', 'Paladin', 5, [18, 10, 14, 9, 12, 16], [4, 5], { armorClass: 18, ...ALDRIC, ...more });
const TABS = { ...inventory.content, ...spells.content };
const down = (id: string, successes: number, failures: number) => paladin(id, { hp: { current: 0, maximum: 44, temporary: 0 }, deathSaves: { successes, failures }, ...(failures < 3 && { conditions: ['Unconscious'] }) });
const live = (over: Partial<SheetLive>): DevCase['props'] => ({ live: { ...DEV_LIVE, ...over } });

// Tamsin keeps her own Intelligence, Wisdom and Charisma in the bear (bogen-zustaende/nachtrag).
const BEAR_ABILITIES = { str: score(19), dex: score(10), con: score(16), int: score(10), wis: score(18), cha: score(12) };
const BEAR: SheetForm = {
  abilities: BEAR_ABILITIES,
  ac: 11, speeds: { walk: 40, climb: 30 }, keepsProficiencies: true, timeLeft: '4 hours left', onRevert: () => {},
  attacks: [
    { name: 'Bite', damageRoll: '1d8+4', attackBonus: 5, damageType: 'piercing', range: 5 },
    { name: 'Claws', damageRoll: '2d6+4', attackBonus: 5, damageType: 'slashing', range: 5 },
  ],
  skills: Object.fromEntries(FIFTH_EDITION_SKILLS.map((skill) => [skill.key, { bonus: BEAR_ABILITIES[skill.ability].modifier, proficient: false }])),
  saves: Object.fromEntries(Object.entries(BEAR_ABILITIES).map(([a, s]) => [a, a === 'wis' || a === 'int' ? { bonus: s.modifier + 3, proficient: true } : { bonus: s.modifier, proficient: false }])),
  printed: {
    size: 'Large', creatureType: 'Large beast', challengeRating: '1', ac: 11, speed: '40 ft., climb 30 ft.', abilities: { str: 19, dex: 10, con: 16, int: 2, wis: 13, cha: 7 },
    senses: 'passive Perception 13',
    traits: [{ name: 'Keen Smell', description: 'The bear has advantage on Wisdom (Perception) checks that rely on smell.' }],
    actions: [{ name: 'Multiattack', description: 'The bear makes two attacks: one with its bite and one with its claws.' }],
  },
} as unknown as SheetForm;

const tamsin = who('tamsin', 'Tamsin', 'Druid', 8, [10, 14, 14, 10, 18, 12], [3, 4], {
  armorClass: 15,
  hp: { current: 45, maximum: 59, temporary: 0, form: { name: 'Brown Bear', current: 34, maximum: 34, effectId: 'bear', creatureId: 'm1', mind: 'own', ability: 'wis', source: { kind: 'feature', name: 'Wild Shape' } } },
  inventory: [{ name: 'Scimitar', quantity: 1, equipped: true }, { name: 'Javelin', quantity: 4, equipped: true }],
  attacks: [
    { name: 'Scimitar', attackBonus: 5, damageRoll: '1d6+2', damageType: 'slashing', range: 5 },
    { name: 'Javelin', attackBonus: 3, damageRoll: '1d6', damageType: 'piercing', range: 5, properties: ['thrown 30/120 ft'] },
  ],
  concentration: { spell: 'Entangle' },
  spellcasting: { ability: 'wisdom', slots: { '1': { total: 4, expended: 0 } }, spells: [{ name: 'Entangle', level: 1, prepared: true }] },
}, 'k1');

// The form's own row, and the Bless that adds its die to the save.
const effects = [
  { id: 'bear', targetCharacterId: 'tamsin', pending: false, hidden: false, effect: { name: 'Wild Shape: Brown Bear', source: { kind: 'feature', name: 'Wild Shape' }, modifiers: [], form: true } },
  { id: 'con-bless', targetCharacterId: 'concentration', sourceCharacterId: 'concentration', concentration: true, pending: false, hidden: false, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] } },
] as unknown as EffectView[];

const part: DevPart = {
  effects,
  cases: [
    {
      id: 'dying', title: 'Dying, on its turn', character: down('dying', 1, 2),
      props: live({ deathSave: { ...DEV_LIVE.deathSave, due: true } }), content: TABS,
    },
    { id: 'view-long', title: 'View only, scrolled', character: paladin('view-long', { hp: { current: 38, maximum: 44, temporary: 5 } }), fight: true, props: { onRoll: undefined, live: undefined }, content: TABS },
    { id: 'stable', title: 'Stable', character: down('stable', 3, 1), content: TABS },
    { id: 'dead', title: 'Dead', character: down('dead', 0, 3), content: TABS },
    { id: 'dying-view', title: 'Dying, as another player sees it', character: down('dying-view', 1, 2), props: { onRoll: undefined, live: undefined }, content: TABS },
    { id: 'tamsin', title: 'As a Brown Bear (druid)', character: tamsin, fight: true, props: { form: BEAR } },
    {
      id: 'concentration', title: 'Concentration in danger',
      character: paladin('concentration', { hp: { current: 34, maximum: 44, temporary: 0 }, concentration: { spell: 'Bless' } }),
      props: live({ concentrationCheck: { dc: 10, damage: 9, spell: 'Bless' } }), content: TABS,
    },
    {
      id: 'proposal', title: 'A death save to accept', character: down('proposal', 1, 2),
      props: live({ deathSave: { ...DEV_LIVE.deathSave, due: true, own: true, pending: { text: 'Rolled 14: 1 success. Apply it?', title: '14 is a success', line: 'Death save, rolled by hand.', accept: () => {} } } }), content: TABS,
    },
    { id: 'heal', title: 'A potion to take', character: paladin('heal', { hp: { current: 20, maximum: 44, temporary: 0 } }), props: live({ pendingHeal: { item: 'Potion of Healing', amount: 7 } }), content: TABS },
  ],
};

export default part;
