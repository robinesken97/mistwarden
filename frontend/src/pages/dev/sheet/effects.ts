// Added for Mistwarden on 2026-12-23.
/** Sample data of 5d S5a for /dev/sheet (./part.ts): the sketches' two Aldrics, as sheets of their own. */

import { createElement } from 'react';
import { InstanceLibraryContext } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import EffectsTab from '@/components/sheet/tab-effects';
import type { TabProps } from '@/components/sheet/types';
import { queryKeys } from '@/hooks/queries';
import { queryClient } from '@/lib/queryClient';
import { api } from '@/services/api';
import type { Character } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import type { Modifier } from '@/utils/rules/effects/model';
import type { DevPart } from './part';

useGameStore.setState({ tokens: Object.fromEntries(['Maren', 'Mira', 'Ilse'].map((name) => [name, { id: name, name, characterId: name }])) as never });

const effect = (on: string, name: string, more: { from?: string; rounds?: number; modifiers?: Modifier[]; canEnd?: boolean; canAccept?: boolean; concentration?: boolean }): EffectView => ({
  id: `${on}:${name}`, targetCharacterId: on, pending: false, hidden: false, canEnd: more.canEnd ?? true, canAccept: more.canAccept ?? false, remainingRounds: more.rounds ?? null,
  ...(more.from && { sourceCharacterId: more.from }), ...(more.concentration && { concentration: true }),
  effect: { name, source: { kind: 'spell', name }, modifiers: more.modifiers ?? [], ...(more.rounds && { duration: { rounds: 10 } }) },
} as unknown as EffectView);
const die = (kind: 'bonus' | 'minusDice', target: 'attack.all' | 'save.all'): Modifier => ({ kind, target, dice: { count: 1, sides: 4 } }) as Modifier;
const bless = (on: string) => effect(on, 'Bless', { from: on, concentration: true, rounds: 7, modifiers: [die('bonus', 'attack.all'), die('bonus', 'save.all')] });
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });

const SCORES = { strength: 18, dexterity: 10, constitution: 14, intelligence: 9, wisdom: 12, charisma: 16 };
const by = <T>(of: (key: string, score: number) => T) => Object.fromEntries(Object.entries(SCORES).map(([key, score]) => [key, of(key, score)]));
// A Paladin's saves: Wisdom and Charisma.
const saves = by((key, score) => ({ proficient: key === 'wisdom' || key === 'charisma', bonus: stat(score).modifier + (key === 'wisdom' || key === 'charisma' ? 3 : 0) }));

const aldric = (id: string, more: object): Character => ({
  id, name: 'Aldric', gameSystem: 'FIFTH_EDITION', campaignId: null,
  data: {
    characterName: 'Aldric', class: 'Paladin', level: 5, race: 'Human', classes: [{ name: 'Paladin', level: 5 }], proficiencyBonus: 3,
    stats: by((_, score) => stat(score)), savingThrows: saves, skills: {}, speed: 30, inventory: [], attacks: [], armorClass: 18, hp: { current: 38, maximum: 44, temporary: 5 },
    concentration: { spell: 'Bless' }, conditions: ['Deafened'], inspiration: false,
    spellcasting: { ability: 'charisma', spellSlots: {}, spells: [{ name: 'Bless', level: 1, prepared: true }] },
    ...more,
  },
} as unknown as Character);

// The states the sketches do not draw: Dispel Magic, an effect offered, a reader, nothing at all, the GM's hand on Inspiration.
const bare = { concentration: undefined, conditions: [], inspiration: false };
const wizard = { class: 'Wizard', classes: [{ name: 'Wizard', level: 9 }], spellcasting: { ability: 'intelligence', slots: { '3': { total: 2, expended: 0 }, '4': { total: 1, expended: 0 } }, spells: [{ name: 'Dispel Magic', level: 3, prepared: true }] } };
const reader = { live: undefined, onRoll: undefined };

// Someone else's spell in ?only=fx-many opens with the library's text; the page has no server, so it is answered here.
const SHIELD_OF_FAITH = { id: 'dev-shield-of-faith', name: 'Shield of Faith', source: 'srd', campaignId: null, level: 1, school: 'Abjuration', description: 'A shimmering field appears and surrounds a creature of your choice within range, granting it a +2 bonus to AC for the duration.' };
Object.assign(api, {
  // The casters' library (./spells) is primed; its picker reads it again.
  listCampaignSpells: async (id: string) => queryClient.getQueryData(queryKeys.campaignSpells(id)) ?? [SHIELD_OF_FAITH],
  // Its own id alone: answered for any, every linked spell on the page would wear this one's symbol.
  getCampaignSpell: async (_campaign: string, id: string) => (id === SHIELD_OF_FAITH.id ? SHIELD_OF_FAITH : null),
});
const withLibrary = (tab: TabProps) => createElement(InstanceLibraryContext.Provider, { value: true }, createElement(EffectsTab, tab));

const part: DevPart = {
  effects: [
    effect('fx-dispel', 'Shield of Faith', { from: 'Mira', rounds: 8, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 } as Modifier], canEnd: false }),
    effect('fx-offer', 'Haste', { from: 'Mira', canAccept: true, rounds: 10 }),
    effect('fx-view', 'Aid', { from: 'Mira', canEnd: false, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 } as Modifier] }),
    effect('fx-view', 'Bane', { canEnd: false, modifiers: [die('minusDice', 'attack.all'), die('minusDice', 'save.all')] }),
    bless('fx'), effect('fx', 'Heroism', { from: 'Maren', modifiers: [{ kind: 'tempHp', amount: 5 } as Modifier] }),
    bless('fx-many'),
    bless('fx-view'),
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
      id: 'fx-many', title: 'Many effects', content: { effects: withLibrary }, character: aldric('fx-many', { conditions: ['Deafened', 'Poisoned', 'Frightened'], exhaustionLevel: 3, inspiration: 2,
        grantedDice: [{ die: 8, from: 'Maren', featureName: 'Bardic Inspiration' }],
        activeEffects: [{ id: 'mage', name: 'Mage Armor', until: 'long' }] }),
      props: { inspirationAsPoints: true, onUseInspiration: () => {} },
    },
    { id: 'fx-dispel', title: 'Dispel Magic', character: aldric('fx-dispel', { ...bare, ...wizard }) },
    { id: 'fx-offer', title: 'Offered effect', character: aldric('fx-offer', bare) },
    { id: 'fx-view', title: 'View only', character: aldric('fx-view', { exhaustionLevel: 3, inspiration: true, conditions: ['Poisoned'] }), props: reader },
    { id: 'fx-none', title: 'Nothing, view only', character: aldric('fx-none', bare), props: reader },
    { id: 'fx-empty', title: 'Nothing yet', character: aldric('fx-empty', bare) },
    { id: 'fx-gm', title: 'The GM, points', character: aldric('fx-gm', { ...bare, inspiration: 2 }), props: { inspirationAsPoints: true, onAdjustInspiration: () => {} } },
    { id: 'fx-gm-none', title: 'The GM, none held', character: aldric('fx-gm-none', bare), props: { onAdjustInspiration: () => {} } },
  ],
};

export default part;
