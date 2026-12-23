// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S5a for /dev/sheet (./part.ts): the sketches' two Aldrics, as sheets of their own. */

import type { Character } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import type { Modifier } from '@/utils/rules/effects/model';
import type { DevPart } from './part';

useGameStore.setState({ tokens: Object.fromEntries(['Maren', 'Mira', 'Ilse'].map((name) => [name, { id: name, name, characterId: name }])) as never });

const effect = (on: string, name: string, more: { from?: string; rounds?: number; modifiers?: Modifier[]; canEnd?: boolean; concentration?: boolean }): EffectView => ({
  id: `${on}:${name}`, targetCharacterId: on, pending: false, hidden: false, canEnd: more.canEnd ?? true, remainingRounds: more.rounds ?? null,
  ...(more.from && { sourceCharacterId: more.from }), ...(more.concentration && { concentration: true }),
  effect: { name, source: { kind: 'spell', name }, modifiers: more.modifiers ?? [], ...(more.rounds && { duration: { rounds: 10 } }) },
} as unknown as EffectView);
const die = (kind: 'bonus' | 'minusDice', target: 'attack.all' | 'save.all'): Modifier => ({ kind, target, dice: { count: 1, sides: 4 } }) as Modifier;
const bless = (on: string) => effect(on, 'Bless', { from: on, concentration: true, rounds: 7, modifiers: [die('bonus', 'attack.all'), die('bonus', 'save.all')] });
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });

const aldric = (id: string, more: object): Character => ({
  id, name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null,
  data: {
    characterName: 'Aldric', class: 'Paladin', level: 5, race: 'Human', classes: [{ name: 'Paladin', level: 5 }], proficiencyBonus: 3,
    stats: { strength: stat(18), dexterity: stat(10), constitution: stat(14), intelligence: stat(9), wisdom: stat(12), charisma: stat(16) },
    savingThrows: {}, skills: {}, speed: 30, inventory: [], attacks: [], armorClass: 18, hp: { current: 38, maximum: 44, temporary: 5 },
    concentration: { spell: 'Bless' }, conditions: ['Deafened'], inspiration: false,
    spellcasting: { ability: 'charisma', spellSlots: {}, spells: [{ name: 'Bless', level: 1, prepared: true }] },
    ...more,
  },
} as unknown as Character);

const part: DevPart = {
  effects: [
    bless('fx'), effect('fx', 'Heroism', { from: 'Maren', modifiers: [{ kind: 'tempHp', amount: 5 } as Modifier] }),
    bless('fx-many'),
    effect('fx-many', 'Aid', { from: 'Mira', modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 } as Modifier] }),
    effect('fx-many', 'Shield of Faith', { from: 'Mira', modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 } as Modifier] }),
    effect('fx-many', 'Protection from Evil and Good', { from: 'Ilse' }),
    effect('fx-many', 'Death Ward', { canEnd: true }),
    effect('fx-many', 'Faerie Fire', { modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' } as Modifier] }),
    effect('fx-many', 'Bane', { modifiers: [die('minusDice', 'attack.all'), die('minusDice', 'save.all')] }),
  ],
  cases: [
    { id: 'fx', title: 'Effects of the sketch', character: aldric('fx', { grantedDice: [{ die: 8, from: 'Maren', featureName: 'Bardic Inspiration' }] }) },
    {
      id: 'fx-many', title: 'Many effects', character: aldric('fx-many', { conditions: ['Deafened', 'Poisoned', 'Frightened'], exhaustionLevel: 3, inspiration: 2,
        grantedDice: [{ die: 8, from: 'Maren', featureName: 'Bardic Inspiration' }],
        activeEffects: [{ id: 'mage', name: 'Mage Armor', until: 'long' }] }),
      props: { inspirationAsPoints: true, onUseInspiration: () => {} },
    },
  ],
};

export default part;
